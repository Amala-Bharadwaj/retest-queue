"""Write one project's issues in Jira API shape, with the Python features of its closes, for js/feature_parity.mjs."""

import argparse
import json
from pathlib import Path

import pandas as pd

TEXT_FIELDS = {"summary", "description"}


def iso(t):
    return None if pd.isna(t) else t.isoformat()


def text(n):
    return " ".join(["w"] * int(n)) if pd.notna(n) else None


def user(u):
    return {"accountId": u} if isinstance(u, str) and u else None


def item(c):
    before, after = c["from"], c["to"]
    if c.field in TEXT_FIELDS:
        before = text(float(before)) if before is not None else None
        after = text(float(after)) if after is not None else None
    out = {"field": c.field, "fromString": before, "toString": after}
    if c.field == "assignee":
        out.update({"from": c["from"], "to": c["to"]})
    return out


def components(histories):
    present = []
    for h in histories:
        for i in h["items"]:
            if i["field"] == "Component":
                if i["fromString"] in present:
                    present.remove(i["fromString"])
                if i["toString"] is not None and i["toString"] not in present:
                    present.append(i["toString"])
    return present


def issue_doc(i, changes, comments):
    histories = [
        {"created": iso(t), "author": user(a), "items": [item(c) for _, c in g.iterrows()]}
        for (t, a), g in changes.groupby(["created", "author"], dropna=False, sort=True)
    ]
    return {
        "key": i.key,
        "fields": {
            "created": iso(i.created),
            "summary": text(i.summary_words),
            "description": text(i.description_words),
            "issuetype": {"name": i.issuetype} if i.issuetype else None,
            "priority": {"name": i.priority} if i.priority else None,
            "reporter": user(i.reporter),
            "assignee": user(i.assignee),
            "components": [{"name": c} for c in components(histories)],
            "comment": {"comments": [
                {"created": iso(c.created), "author": user(c.author), "body": text(c.words)}
                for _, c in comments.iterrows()
            ]},
        },
        "changelog": {"histories": histories},
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--raw", default="data/raw")
    parser.add_argument("--closes", default="data/closes.parquet")
    parser.add_argument("--repo", default="Apache")
    parser.add_argument("--project", default="DELTASPIKE")
    parser.add_argument("--out", default="data/feature_parity.json")
    args = parser.parse_args()

    repo = [("repo", "==", args.repo)]
    issues = pd.read_parquet(Path(args.raw) / "issues", filters=repo)
    issues = issues[(issues.project == args.project) & issues.created.notna()].drop_duplicates("key")
    changes = pd.read_parquet(Path(args.raw) / "changes", filters=repo)
    comments = pd.read_parquet(Path(args.raw) / "comments", filters=repo)
    changes = {k: g for k, g in changes[changes.key.isin(issues.key)].groupby("key")}
    comments = {k: g for k, g in comments[comments.key.isin(issues.key)].groupby("key")}
    empty = pd.DataFrame(columns=["created", "author", "field", "from", "to", "words"])
    docs = [issue_doc(i, changes.get(i.key, empty), comments.get(i.key, empty)) for _, i in issues.iterrows()]

    closes = pd.read_parquet(args.closes, filters=repo)
    closes = closes[closes.project == args.project].drop(columns="repo")
    closes["closed"] = closes.closed.astype("int64") // 10**6
    Path(args.out).write_text(json.dumps({
        "issues": docs,
        "closes": json.loads(closes.to_json(orient="records")),
    }))
    print(f"{len(docs)} issues, {len(closes)} closes")


if __name__ == "__main__":
    main()
