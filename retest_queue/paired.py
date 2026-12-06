"""Paired model-minus-random gain, bootstrapped over held-out projects, and a gate that only looks at earlier weeks."""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

from retest_queue.train import BOOTSTRAP, LIST_SIZES, weekly_recall


def week_table(scores, k):
    """Per project-week: reopens, reopens caught by the top k, and the expected catch of a random k."""
    rows = []
    for (pid, week), w in scores.groupby(["project_id", "week"]):
        r = w.reopened.sum()
        if r:
            rows.append((pid, week, r, w.nlargest(k, "score").reopened.sum(), r * min(k, len(w)) / len(w)))
    return pd.DataFrame(rows, columns=["project_id", "week", "reopens", "caught", "expected"])


def project_bootstrap(weeks, rng):
    per = weeks.groupby("project_id")[["reopens", "caught", "expected"]].sum().to_numpy()
    idx = rng.integers(0, len(per), size=(BOOTSTRAP, len(per)))
    boot = per[idx].sum(axis=1)
    gain = (boot[:, 1] - boot[:, 2]) / boot[:, 0]
    total = per.sum(axis=0)
    return {
        "projects": len(per),
        "gain": (total[1] - total[2]) / total[0],
        "gain_ci": np.percentile(gain, [2.5, 97.5]).tolist(),
        "excludes_zero": bool(np.percentile(gain, 2.5) > 0),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--scores", default="data/scores.parquet")
    parser.add_argument("--per-project", default="results/per_project.csv")
    parser.add_argument("--out", default="results/paired_gain.json")
    args = parser.parse_args()
    rng = np.random.default_rng(0)
    scores = pd.read_parquet(args.scores)
    per_project = pd.read_csv(args.per_project)

    result = {}
    for k in LIST_SIZES:
        weeks = week_table(scores, k)
        shown = per_project.loc[per_project[f"beats_random@{k}"], "project"]
        selected = per_project[per_project[f"beats_random@{k}"]]
        gains = selected[f"recall@{k}"] - selected[f"random_recall@{k}"]

        cutoff = weeks.groupby("project_id").week.transform(lambda w: w.sort_values().iloc[len(w) // 2])
        early = scores.merge(weeks.loc[weeks.week < cutoff, ["project_id", "week"]], on=["project_id", "week"])
        gate = {pid: weekly_recall(g, k, rng)["beats_random"] for pid, g in early.groupby("project_id")}
        late = weeks[weeks.week >= cutoff]
        gated = late[late.project_id.map(gate).eq(True)]

        result[f"k={k}"] = {
            "all_projects": project_bootstrap(weeks, rng),
            "shown_projects_in_sample": {
                "projects": len(shown),
                "mean_gain": gains.mean(),
                "pooled": project_bootstrap(weeks[weeks.project_id.isin(shown)], rng),
            },
            "earlier_weeks_gate": {
                "all_projects_later_half": project_bootstrap(late, rng),
                "gated_projects_later_half": project_bootstrap(gated, rng),
            },
        }
    Path(args.out).write_text(json.dumps(result, indent=1, default=float))
    print(json.dumps(result, indent=1, default=float))


if __name__ == "__main__":
    main()
