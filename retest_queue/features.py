"""Turn extracted Jira history into one row per close event, using only what was known at close time."""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

REOPEN_STATUSES = {"reopened", "reopen", "re-opened"}
WORK_DONE = {"fixed", "done", "complete", "implemented", "resolved", "partially completed"}
HORIZON_DAYS = 30
SMOOTHING = 10
GLOBAL_RATE = 0.03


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
    """Events of the same issue at or before each close; events sharing a timestamp are all counted."""
    per_time = events.assign(v=1 if value is None else events[value]).groupby(["key", "created"], as_index=False).v.sum()
    per_time[name] = per_time.sort_values("created").groupby("key").v.cumsum()
    merged = asof(closes[["close_id", "key", "closed"]], per_time[["key", "created", name]], "backward", exact=True)
    return merged.set_index("close_id")[name].fillna(0)


def value_at_close(closes, changes, field, current):
    later = changes.loc[changes.field == field, ["key", "created", "from"]]
    merged = asof(closes[["close_id", "key", "closed"]], later, "forward").set_index("close_id")
    at_close = merged["from"].where(merged["created"].notna())
    return at_close.fillna(closes.set_index("close_id")[current]) if current else at_close


def assignee_at_close(closes, changes, issues):
    moves = changes.loc[changes.field == "assignee", ["key", "created", "from", "to"]]
    base = closes[["close_id", "key", "closed"]]
    before = asof(base, moves[["key", "created", "to"]], "backward", exact=True).set_index("close_id")
    after = asof(base, moves[["key", "created", "from"]], "forward").set_index("close_id")
    current = closes.key.map(issues.assignee)
    return before["to"].where(before["created"].notna(), after["from"].where(after["created"].notna(), current))


def components_at_close(closes, changes):
    comp = changes.loc[changes.field == "Component", ["key", "created", "from", "to"]]
    events = pd.concat([
        comp.dropna(subset=["to"]).assign(component=lambda d: d["to"], added=True),
        comp.dropna(subset=["from"]).assign(component=lambda d: d["from"], added=False),
    ])[["key", "created", "component", "added"]]
    m = events.merge(closes[["close_id", "key", "closed"]], on="key")
    last_before = m[m.created <= m.closed].sort_values("created").groupby(["close_id", "component"]).added.last()
    first_after = m[m.created > m.closed].sort_values("created").groupby(["close_id", "component"]).added.first()
    present = pd.concat([last_before[last_before], first_after[~first_after]]).reset_index()
    joined = present.drop_duplicates(["close_id", "component"]).groupby("close_id").component.agg("|".join)
    return joined.reindex(closes.index)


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

    week_ago = closes[["close_id", "key"]].assign(closed=closes.closed - pd.Timedelta(days=7))
    just_before = closes[["close_id", "key"]].assign(closed=closes.closed - pd.Timedelta(minutes=10))
    for col, events in (("comments", comments), ("status_changes", changes[changes.field == "status"]),
                        ("field_changes", changes)):
        closes[f"{col}_7d"] = count_before(just_before, events, "n") - count_before(week_ago, events, "n")
    closes["field_changes"] = count_before(closes, changes, "n")
    closes["assignee"] = assignee_at_close(closes, changes, issues)
    closes["components"] = components_at_close(closes, changes)

    closes["resolver_is_reporter"] = (closes.resolver == closes.reporter).astype(int)
    closes["closed_weekend"] = (closes.closed.dt.dayofweek >= 5).astype(int)
    closes["repo"] = repo
    return closes.drop(columns=["close_id", "created", "resolver", "reopened_at"]).reset_index(drop=True)


def past_counts(df, by, events, at):
    """Closes by the same group whose 30-day outcome was already known at time `at`, and how many were reopened."""
    ev = events.dropna(subset=by).sort_values("known_at")
    ev = ev.assign(n=ev.groupby(by).cumcount() + 1, r=ev.groupby(by).y.cumsum())[by + ["known_at", "n", "r"]]
    q = df[by + ["row"]].assign(t=at).dropna(subset=by).sort_values("t")
    merged = pd.merge_asof(q, ev, left_on="t", right_on="known_at", by=by, direction="backward")
    merged = merged.set_index("row").reindex(df.row)
    return merged.n.fillna(0).to_numpy(), merged.r.fillna(0).to_numpy()


def smoothed(n, r, prior):
    return (r + SMOOTHING * prior) / (n + SMOOTHING)


def add_history(df):
    """Past reopen rates of the project, reporter, assignee and components, from outcomes known before each close."""
    df = df.reset_index(drop=True).assign(row=lambda d: np.arange(len(d)))
    done = df.resolution.fillna("").str.strip().str.lower().isin(WORK_DONE)
    events = df[done].assign(
        known_at=df.closed + pd.Timedelta(days=HORIZON_DAYS),
        y=(df.days_to_reopen <= HORIZON_DAYS).astype(int),
    )

    proj = ["repo", "project"]
    n_now, r_now = past_counts(df, proj, events, df.closed)
    n_old, r_old = past_counts(df, proj, events, df.closed - pd.Timedelta(days=365))
    df["project_rate"] = smoothed(n_now - n_old, r_now - r_old, GLOBAL_RATE)

    for person in ("reporter", "assignee"):
        n, r = past_counts(df, ["repo", "project", person], events, df.closed)
        df[f"{person}_rate"] = smoothed(n, r, df.project_rate)

    comps = df[["row", "repo", "project", "closed", "components"]].assign(
        component=df.components.str.split("|")).explode("component").dropna(subset=["component"])
    comp_events = events.assign(component=events.components.str.split("|")).explode("component")
    comps = comps.reset_index(drop=True).rename(columns={"row": "close_row"}).assign(row=lambda d: np.arange(len(d)))
    n, r = past_counts(comps, proj + ["component"], comp_events, comps.closed)
    comps["rate"] = smoothed(n, r, df.project_rate.to_numpy()[comps.close_row])
    df["component_rate"] = comps.groupby("close_row").rate.max().reindex(df.row).fillna(df.project_rate).to_numpy()
    return df.drop(columns="row")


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
    add_history(pd.concat(frames, ignore_index=True)).to_parquet(args.out, index=False)


if __name__ == "__main__":
    main()
