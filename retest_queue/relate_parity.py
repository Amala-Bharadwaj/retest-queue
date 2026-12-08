"""Check that the history rates and linked-issue features read from the Relate store match the pandas features on every close of one project."""

import argparse
import json
from pathlib import Path

import pandas as pd

from retest_queue import graph, relate_store
from retest_queue.features import REOPEN_STATUSES, empty


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--raw", default="data/raw")
    parser.add_argument("--parity", default="data/feature_parity.json")
    parser.add_argument("--repo", default="Apache")
    parser.add_argument("--closes", default="data/closes.parquet")
    parser.add_argument("--out", default="results/relate_parity.json")
    args = parser.parse_args()

    data = json.loads(Path(args.parity).read_text(encoding="utf-8"))
    keys = {i["key"] for i in data["issues"]}
    closes = pd.DataFrame(data["closes"]).assign(repo=args.repo)
    closes["closed"] = pd.to_datetime(closes.closed, unit="ms", utc=True)

    raw = Path(args.raw)
    changes = pd.read_parquet(raw / "changes", filters=[("repo", "==", args.repo), ("key", "in", sorted(keys)),
                                                       ("field", "in", ["Link", "resolution", "status"])])
    changes = changes.dropna(subset=["created"])
    issues = pd.DataFrame({"repo": args.repo, "key": sorted(keys)}).set_index(["repo", "key"])
    resolutions = changes[changes.field == "resolution"]
    reopens = pd.concat([
        resolutions.loc[~empty(resolutions["from"]) & empty(resolutions["to"]), ["repo", "key", "created"]],
        changes.loc[(changes.field == "status") & changes["to"].str.lower().isin(REOPEN_STATUSES), ["repo", "key", "created"]],
    ]).drop_duplicates()
    expected = graph.graph_features(closes, graph.link_events(changes[changes.field == "Link"]), resolutions, reopens, issues)

    db = relate_store.build(data["issues"], ":memory:")
    project = data["closes"][0]["project"]
    stored = pd.read_parquet(args.closes, filters=[("repo", "==", args.repo), ("project", "==", project)])
    relate_store.add_closes(db, stored)
    mismatches = []
    for row, close in enumerate(data["closes"]):
        got = relate_store.graph_features(db, close["key"], close["closed"])
        want = dict(zip(graph.GRAPH, map(int, expected[row])))
        rates = relate_store.history_rates(db, f"{close['key']}@{close['closed']}", project, close["closed"])
        off = {k: (v, close[k]) for k, v in rates.items() if abs(v - close[k]) > 1e-9}
        if got != want or off:
            mismatches.append({"key": close["key"], "closed": close["closed"], "relate": got, "pandas": want, "rates": off})

    report = {"closes": len(closes), "with_linked_issue": int((expected.sum(axis=1) > 0).sum()),
              "mismatches": len(mismatches), "examples": mismatches[:5]}
    Path(args.out).write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))
    if mismatches:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
