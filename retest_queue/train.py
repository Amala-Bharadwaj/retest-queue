"""Train the reopen ranker, evaluate weekly re-test lists on held-out projects, and export the model for JavaScript."""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold

from retest_queue.features import GLOBAL_RATE, HORIZON_DAYS, SMOOTHING, WORK_DONE
from retest_queue.graph import GRAPH

MIN_CLOSES = 500
MIN_REOPENS = 50
LIST_SIZES = (5, 10)
CATEGORY_LEVELS = 12
BOOTSTRAP = 2000

NUMERIC = [
    "days_open", "days_idle", "prior_reopens", "comments", "comment_words", "people",
    "status_changes", "assignee_changes", "attachments", "links", "fix_version_changes",
    "summary_words", "description_words", "field_changes",
    "comments_7d", "status_changes_7d", "field_changes_7d",
]
RATES = ["project_rate", "reporter_rate", "assignee_rate", "component_rate"]
BINARY = ["resolver_is_reporter", "closed_weekend"]
CATEGORICAL = ["issuetype", "priority", "resolution"]

REASONS = {
    "days_open": "open for a long time before it was closed",
    "days_idle": "closed long after anyone last touched it",
    "prior_reopens": "has been reopened before",
    "comments": "long discussion before closing",
    "comment_words": "a lot of comment text before closing",
    "people": "many people involved",
    "status_changes": "moved through many statuses",
    "assignee_changes": "reassigned several times",
    "attachments": "has attachments such as logs or screenshots",
    "links": "linked to other issues",
    "fix_version_changes": "fix version was changed",
    "summary_words": "long summary",
    "description_words": "long description",
    "resolver_is_reporter": "closed by the person who reported it",
    "closed_weekend": "closed on a weekend",
    "field_changes": "edited many times before closing",
    "comments_7d": "discussed in the week before closing",
    "status_changes_7d": "moved between statuses in the week before closing",
    "field_changes_7d": "edited in the week before closing",
    "project_rate": "this project's recent reopen rate is high",
    "reporter_rate": "this reporter's past issues were often reopened",
    "assignee_rate": "this assignee's past issues were often reopened",
    "component_rate": "issues in this component were often reopened",
    "linked_open": "linked to issues that were still open when it was closed",
    "linked_waiting_open": "closed while an issue it waits on was still open",
    "linked_reopened_recent": "a linked issue was reopened in the last 90 days",
}


def label(closes, horizon):
    """One row per close that is still closed when the weekly list is made, labelled by reopen within the horizon."""
    week = closes.closed.dt.tz_convert(None).dt.to_period("W-SUN").dt.start_time
    list_at = (week + pd.Timedelta(days=7)).dt.tz_localize("UTC")
    days_to_list = (list_at - closes.closed).dt.total_seconds() / 86400
    keep = (closes.followup_days >= horizon + 7) & ~(closes.days_to_reopen <= days_to_list)
    out = closes[keep].assign(week=week[keep], reopened=(closes.days_to_reopen[keep] <= horizon).astype(int))
    out["project_id"] = out.repo + "/" + out.project
    return out


def select_projects(df):
    stats = df.groupby("project_id").agg(closes=("reopened", "size"), reopens=("reopened", "sum"))
    return stats[(stats.closes >= MIN_CLOSES) & (stats.reopens >= MIN_REOPENS)]


def normalise(df):
    df = df.copy()
    for col in CATEGORICAL:
        df[col] = df[col].fillna("").astype(str).str.strip().str.lower()
    return df


def design(df, levels):
    x = pd.DataFrame(index=df.index)
    for col in NUMERIC:
        x[col] = np.log1p(df[col].clip(lower=0).astype(float))
    for col in RATES + BINARY:
        x[col] = df[col].astype(float)
    for col in CATEGORICAL:
        value = df[col].where(df[col].isin(levels[col]), "other")
        for level in levels[col] + ["other"]:
            x[f"{col}={level}"] = (value == level).astype(float)
    return x


def fit(train):
    levels = {c: train[c].value_counts().index[:CATEGORY_LEVELS].tolist() for c in CATEGORICAL}
    levels = {c: [v for v in vals if v not in ("", "other")] for c, vals in levels.items()}
    x = design(train, levels)
    mean, scale = x.mean(), x.std().replace(0, 1)
    model = LogisticRegression(max_iter=2000)
    model.fit((x - mean) / scale, train.reopened)
    return {"levels": levels, "mean": mean, "scale": scale, "model": model}


def predict(fitted, df):
    x = (design(df, fitted["levels"]) - fitted["mean"]) / fitted["scale"]
    return fitted["model"].decision_function(x)


def weekly_recall(df, k, rng):
    """Pooled share of reopens caught by a top-k list each week, versus the expected share for a random k."""
    weeks = []
    for _, w in df.groupby("week"):
        r = w.reopened.sum()
        if r == 0:
            continue
        top = w.nlargest(k, "score")
        weeks.append((r, top.reopened.sum(), r * min(k, len(w)) / len(w)))
    weeks = np.array(weeks)
    total, caught, expected = weeks.sum(axis=0)
    idx = rng.integers(0, len(weeks), size=(BOOTSTRAP, len(weeks)))
    boot = weeks[idx].sum(axis=1)
    model_b, random_b = boot[:, 1] / boot[:, 0], boot[:, 2] / boot[:, 0]
    diff = model_b - random_b
    return {
        "k": k,
        "weeks_with_reopens": int(len(weeks)),
        "reopens": int(total),
        "recall": caught / total,
        "recall_ci": np.percentile(model_b, [2.5, 97.5]).tolist(),
        "random_recall": expected / total,
        "random_recall_ci": np.percentile(random_b, [2.5, 97.5]).tolist(),
        "lift_ci": np.percentile(diff, [2.5, 97.5]).tolist(),
        "beats_random": bool(np.percentile(diff, 2.5) > 0),
    }


def category_reason(col, level):
    if level == "other":
        return {"issuetype": "an uncommon issue type", "priority": "an uncommon priority", "resolution": "closed with an uncommon resolution"}.get(col, f"uncommon {col}")
    if col == "issuetype":
        return f"{'an' if level[0] in 'aeiou' else 'a'} {level}, a type that often comes back"
    if col == "priority":
        return f"marked {level} priority"
    if col == "resolution":
        return f"closed as {level}"
    return f"{col} is {level}"


def export(fitted, path):
    coef = fitted["model"].coef_[0]
    names = list(fitted["mean"].index)
    reasons = dict(REASONS)
    for name in names:
        if "=" in name:
            col, level = name.split("=", 1)
            reasons[name] = category_reason(col, level)
    model = {
        "horizon_days": HORIZON_DAYS,
        "history": {"smoothing": SMOOTHING, "global_rate": GLOBAL_RATE, "project_window_days": 365},
        "numeric": [{"name": c, "transform": "log1p"} for c in NUMERIC]
        + [{"name": c, "transform": "none"} for c in RATES + BINARY],
        "categorical": fitted["levels"],
        "features": names,
        "mean": dict(zip(names, fitted["mean"].round(10).tolist())),
        "scale": dict(zip(names, fitted["scale"].round(10).tolist())),
        "coef": dict(zip(names, coef.round(10).tolist())),
        "intercept": round(float(fitted["model"].intercept_[0]), 10),
        "reasons": {n: reasons[n] for n in names},
    }
    path.write_text(json.dumps(model, indent=1))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--closes", default="data/closes.parquet")
    parser.add_argument("--results", default="results")
    parser.add_argument("--graph", action="store_true", help="add the issue-link graph features from retest_queue.graph")
    args = parser.parse_args()
    if args.graph:
        NUMERIC.extend(GRAPH)
    out = Path(args.results)
    out.mkdir(exist_ok=True)
    rng = np.random.default_rng(0)

    df = normalise(label(pd.read_parquet(args.closes), HORIZON_DAYS))
    projects = select_projects(df)
    df = df[df.project_id.isin(projects.index)].reset_index(drop=True)
    fold = np.empty(len(df), dtype=int)
    for i, (_, test_idx) in enumerate(GroupKFold(n_splits=5).split(df, groups=df.project_id)):
        fold[test_idx] = i
    df = df.assign(fold=fold)
    df = df[df.resolution.isin(WORK_DONE)]
    df = df[df.groupby("project_id").reopened.transform("sum") > 0].reset_index(drop=True)
    projects = projects.loc[df.project_id.unique()]
    print(f"{len(projects)} projects, {len(df)} closes, {df.reopened.sum()} reopened within {HORIZON_DAYS} days")

    df["score"] = np.nan
    for i in range(5):
        test = df.fold == i
        fitted = fit(df[~test])
        df.loc[test, "score"] = predict(fitted, df[test])
    df[["project_id", "week", "reopened", "score"]].to_parquet(Path(args.closes).with_name(Path(args.closes).name.replace("closes", "scores")))

    rows = []
    for pid, g in df.groupby("project_id"):
        row = {"project": pid, "closes": len(g), "reopens": int(g.reopened.sum()),
               "reopen_rate": g.reopened.mean(), "auc": roc_auc_score(g.reopened, g.score)}
        for k in LIST_SIZES:
            r = weekly_recall(g, k, rng)
            row.update({f"{key}@{k}": v for key, v in r.items() if key != "k"})
        rows.append(row)
    per_project = pd.DataFrame(rows).sort_values("closes", ascending=False)
    per_project.to_csv(out / "per_project.csv", index=False)

    pooled = {"projects": len(projects), "closes": len(df), "reopens": int(df.reopened.sum()),
              "auc_pooled": roc_auc_score(df.reopened, df.score),
              "auc_median_project": per_project.auc.median()}
    for k in LIST_SIZES:
        pooled[f"projects_beating_random@{k}"] = int(per_project[f"beats_random@{k}"].sum())
        pooled[f"median_recall@{k}"] = per_project[f"recall@{k}"].median()
        pooled[f"median_random_recall@{k}"] = per_project[f"random_recall@{k}"].median()
        caught = (per_project[f"recall@{k}"] * per_project[f"reopens@{k}"]).sum()
        expected = (per_project[f"random_recall@{k}"] * per_project[f"reopens@{k}"]).sum()
        pooled[f"pooled_recall@{k}"] = caught / per_project[f"reopens@{k}"].sum()
        pooled[f"pooled_random_recall@{k}"] = expected / per_project[f"reopens@{k}"].sum()
        idx = rng.integers(0, len(per_project), size=(BOOTSTRAP, len(per_project)))
        reopens = per_project[f"reopens@{k}"].to_numpy()[idx].sum(axis=1)
        caught_b = (per_project[f"recall@{k}"] * per_project[f"reopens@{k}"]).to_numpy()[idx].sum(axis=1)
        expected_b = (per_project[f"random_recall@{k}"] * per_project[f"reopens@{k}"]).to_numpy()[idx].sum(axis=1)
        pooled[f"pooled_recall_ci@{k}"] = np.percentile(caught_b / reopens, [2.5, 97.5]).tolist()
        pooled[f"pooled_random_recall_ci@{k}"] = np.percentile(expected_b / reopens, [2.5, 97.5]).tolist()
    (out / "summary.json").write_text(json.dumps(pooled, indent=1, default=float))
    print(json.dumps(pooled, indent=1, default=float))

    fitted = fit(df)
    export(fitted, out / "model.json")
    gate = {p: {f"show_list@{k}": bool(r[f"beats_random@{k}"]) for k in LIST_SIZES}
            for p, r in per_project.set_index("project").iterrows()}
    (out / "project_gate.json").write_text(json.dumps(gate, indent=1))

    sample = df.sample(300, random_state=0)
    sample = sample.assign(python_logit=predict(fitted, sample))
    cols = NUMERIC + RATES + BINARY + CATEGORICAL + ["python_logit"]
    (out / "parity_sample.json").write_text(sample[cols].to_json(orient="records"))


if __name__ == "__main__":
    main()
