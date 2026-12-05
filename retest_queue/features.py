"""Turn extracted Jira history into one row per close event, using only what was known at close time."""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

REOPEN_STATUSES = {"reopened", "reopen", "re-opened"}


def empty(s):
    return s.isna() | (s.astype(str).str.strip() == "")


def load(raw, table, repo):
    df = pd.read_parquet(raw / table, filters=[("repo", "==", repo)])
    return df.dropna(subset=["created"]).sort_values("created", kind="stable")


def asof(closes, events, direction, exact=False):
    """Attach the nearest event of the same issue before (backward) or after (forward) each close."""
    return pd.merge_asof(
        closes.sort_values("closed"),
        events.sort_values("created"),
        left_on="closed",
        right_on="created",
        by="key",
        direction=direction,
        allow_exact_matches=exact,
    )


def count_before(closes, events, name, value=None):
    events = events[["key", "created"]].copy() if value is None else events[["key", "created", value]].copy()
    events = events.sort_values("created")
    events[name] = events.groupby("key").cumcount() + 1 if value is None else events.groupby("key")[value].cumsum()
    merged = asof(closes[["close_id", "key", "closed"]], events[["key", "created", name]], "backward", exact=True)
    return merged.set_index("close_id")[name].fillna(0)


def value_at_close(closes, changes, field, current):
    later = changes.loc[changes.field == field, ["key", "created", "from"]]
    merged = asof(closes[["close_id", "key", "closed"]], later, "forward").set_index("close_id")
    at_close = merged["from"].where(merged["created"].notna())
    return at_close.fillna(closes.set_index("close_id")[current]) if current else at_close


def build(raw, repo):
    issues = load(raw, "issues", repo).drop_duplicates("key").set_index("key")
    changes = load(raw, "changes", repo)
    comments = load(raw, "comments", repo)
    data_end = max(changes.created.max(), comments.created.max(), issues.created.max())

    res = changes[changes.field == "resolution"]
    closes = res[empty(res["from"]) & ~empty(res["to"])].rename(
        columns={"created": "closed", "author": "resolver", "to": "resolution"}
    )[["key", "closed", "resolver", "resolution"]]
    closes = closes[closes.key.isin(issues.index)].reset_index(drop=True)
    closes["close_id"] = np.arange(len(closes))

    reopens = pd.concat([
        res.loc[~empty(res["from"]) & empty(res["to"]), ["key", "created"]],
        changes.loc[(changes.field == "status") & changes["to"].str.lower().isin(REOPEN_STATUSES), ["key", "created"]],
    ]).drop_duplicates()
    nxt = asof(closes[["close_id", "key", "closed"]], reopens, "forward").set_index("close_id")

    closes = closes.join(issues[["project", "created", "issuetype", "priority", "reporter",
                                 "summary_words", "description_words"]], on="key")
    closes = closes.set_index("close_id", drop=False)
    closes["reopened_at"] = nxt["created"]
    closes["days_to_reopen"] = (closes.reopened_at - closes.closed).dt.total_seconds() / 86400
    closes["followup_days"] = (data_end - closes.closed).dt.total_seconds() / 86400

    closes["issuetype"] = value_at_close(closes, changes, "issuetype", "issuetype")
    closes["priority"] = value_at_close(closes, changes, "priority", "priority")
    for text in ("summary", "description"):
        later = value_at_close(closes, changes, text, None)
        closes[f"{text}_words"] = pd.to_numeric(later, errors="coerce").fillna(closes[f"{text}_words"])

    closes["days_open"] = (closes.closed - closes.created).dt.total_seconds() / 86400
    closes["prior_reopens"] = count_before(closes, reopens, "n")
    closes["comments"] = count_before(closes, comments, "n")
    closes["comment_words"] = count_before(closes, comments, "n", "words")
    for col, field in (("status_changes", "status"), ("assignee_changes", "assignee"),
                       ("attachments", "Attachment"), ("links", "Link"), ("fix_version_changes", "Fix Version")):
        closes[col] = count_before(closes, changes[changes.field == field], "n")

    activity = pd.concat([changes[["key", "created", "author"]], comments[["key", "created", "author"]]])
    activity = activity[activity.created.notna()]
    window = closes[["close_id", "key"]].assign(closed=closes.closed - pd.Timedelta(minutes=10))
    last = asof(window, activity[["key", "created"]].assign(t=activity.created), "backward")
    last = last.set_index("close_id")["t"].fillna(closes.created)
    closes["days_idle"] = ((closes.closed - last).dt.total_seconds() / 86400).clip(lower=0)
    people = activity.merge(closes[["close_id", "key", "closed"]], on="key")
    people = people[people.created < people.closed].groupby("close_id").author.nunique()
    closes["people"] = people.reindex(closes.index).fillna(0)

    closes["resolver_is_reporter"] = (closes.resolver == closes.reporter).astype(int)
    closes["closed_weekend"] = (closes.closed.dt.dayofweek >= 5).astype(int)
    closes["repo"] = repo
    return closes.drop(columns=["close_id", "created", "resolver", "reporter", "reopened_at"]).reset_index(drop=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--raw", default="data/raw")
    parser.add_argument("--out", default="data/closes.parquet")
    args = parser.parse_args()

    raw = Path(args.raw)
    repos = sorted(pd.read_parquet(raw / "issues", columns=["repo"]).repo.unique())
    frames = []
    for repo in repos:
        frames.append(build(raw, repo))
        print(f"{repo}: {len(frames[-1])} closes", flush=True)
    pd.concat(frames, ignore_index=True).to_parquet(args.out, index=False)


if __name__ == "__main__":
    main()
