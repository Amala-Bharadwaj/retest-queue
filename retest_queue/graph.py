"""Issue-link graph features at close time: the state of the issues each closed issue is linked to."""

import argparse
from pathlib import Path

import pandas as pd

from retest_queue.features import REOPEN_STATUSES, empty

LINK = r"^This issue (.+?) ([A-Za-z][A-Za-z0-9_]*-\d+)\s*$"
WAITING_ON = {"is blocked by", "is blocked by-legacy", "depends on", "depends upon", "depends",
              "is caused by", "is part of", "is a dependency of"}
RECENT_DAYS = 90
GRAPH = ["linked_open", "linked_waiting_open", "linked_reopened_recent"]


def link_events(changes):
    rows = []
    for side, added in (("to", True), ("from", False)):
        part = changes.loc[changes[side].notna(), ["repo", "key", "created", side]]
        rel = part[side].str.extract(LINK)
        rows.append(part.assign(relation=rel[0].str.lower(), target=rel[1], added=added).dropna(subset=["target"]))
    return pd.concat(rows)[["repo", "key", "created", "relation", "target", "added"]]


def active_links(closes, links):
    """Links of each closed issue that exist at the moment it is closed."""
    m = closes[["row", "repo", "key", "closed"]].merge(links, on=["repo", "key"])
    m = m[m.created <= m.closed].sort_values("created", kind="stable")
    last = m.groupby(["row", "target"]).tail(1)
    return last[last.added][["row", "repo", "closed", "relation", "target"]]


def state_at(active, events, when, name):
    """The latest event of the target issue at or before `when` for each active link."""
    q = active.assign(t=when).sort_values("t")
    ev = events.rename(columns={"key": "target"}).sort_values("created")
    out = pd.merge_asof(q, ev, left_on="t", right_on="created", by=["repo", "target"], direction="backward")
    return out.rename(columns={"created": f"{name}_at"})


def graph_features(closes, links, resolutions, reopens, issues):
    closes = closes.assign(row=range(len(closes)))
    act = active_links(closes, links)
    act = act[act.set_index(["repo", "target"]).index.isin(issues.index)]

    res = resolutions.assign(resolved=~empty(resolutions["to"]))[["repo", "key", "created", "resolved"]]
    act = state_at(act, res, act.closed, "res")
    act["open"] = ~act.resolved.eq(True)

    rec = reopens[["repo", "key", "created"]]
    act = state_at(act.drop(columns=["res_at", "resolved"]), rec, act.closed, "reopen")
    act["reopened_recent"] = (act.closed - act.reopen_at).dt.days.le(RECENT_DAYS)

    g = act.groupby("row")
    feats = pd.DataFrame({
        "linked_open": g.open.sum(),
        "linked_waiting_open": act[act.open & act.relation.isin(WAITING_ON)].groupby("row").size(),
        "linked_reopened_recent": g.reopened_recent.sum(),
    }).reindex(closes.row).fillna(0).astype(int)
    return feats.to_numpy()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--raw", default="data/raw")
    parser.add_argument("--closes", default="data/closes.parquet")
    parser.add_argument("--out", default="data/closes_graph.parquet")
    args = parser.parse_args()
    raw = Path(args.raw)

    closes = pd.read_parquet(args.closes)
    out = []
    for repo, part in closes.groupby("repo", sort=True):
        changes = pd.read_parquet(raw / "changes", filters=[("repo", "==", repo), ("field", "in", ["Link", "resolution", "status"])])
        changes = changes.dropna(subset=["created"])
        issues = pd.read_parquet(raw / "issues", columns=["repo", "key"], filters=[("repo", "==", repo)]).drop_duplicates()
        issues = issues.set_index(["repo", "key"])
        links = link_events(changes[changes.field == "Link"])
        resolutions = changes[changes.field == "resolution"]
        reopens = pd.concat([
            resolutions.loc[~empty(resolutions["from"]) & empty(resolutions["to"]), ["repo", "key", "created"]],
            changes.loc[(changes.field == "status") & changes["to"].str.lower().isin(REOPEN_STATUSES), ["repo", "key", "created"]],
        ]).drop_duplicates()
        feats = graph_features(part.reset_index(drop=True), links, resolutions, reopens, issues)
        out.append(part.assign(**{c: feats[:, i] for i, c in enumerate(GRAPH)}))
        print(f"{repo}: {len(part)} closes, {int((feats[:, 0] > 0).sum())} with an open linked issue", flush=True)
    pd.concat(out).sort_index().to_parquet(args.out, index=False)


if __name__ == "__main__":
    main()
