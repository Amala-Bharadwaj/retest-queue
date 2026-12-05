"""Extract issues, comments and field changes from the Public Jira Dataset in MongoDB to Parquet."""

import argparse
import re
from pathlib import Path

import pandas as pd
from pymongo import MongoClient

KEPT_FIELDS = {
    "status", "resolution", "assignee", "priority", "issuetype", "summary",
    "description", "Link", "Attachment", "Fix Version", "Version", "Component",
}
TEXT_FIELDS = {"summary", "description"}

PROJECTION = {
    "key": 1,
    "fields.project.key": 1,
    "fields.created": 1,
    "fields.issuetype.name": 1,
    "fields.priority.name": 1,
    "fields.resolution.name": 1,
    "fields.status.name": 1,
    "fields.reporter.key": 1,
    "fields.assignee.key": 1,
    "fields.summary": 1,
    "fields.description": 1,
    "fields.comments.created": 1,
    "fields.comments.author.key": 1,
    "fields.comments.body": 1,
    "changelog.histories.created": 1,
    "changelog.histories.author.key": 1,
    "changelog.histories.items.field": 1,
    "changelog.histories.items.fromString": 1,
    "changelog.histories.items.toString": 1,
}

USER = re.compile(r"\|([0-9a-f-]{36})\|")


def user(obj):
    key = (obj or {}).get("key") or ""
    m = USER.search(key)
    return m.group(1) if m else key or None


def name(obj):
    return (obj or {}).get("name")


def words(text):
    return len(text.split()) if text else 0


def write(out_dir, repo, part, tables):
    for table, rows in tables.items():
        df = pd.DataFrame(rows)
        df.insert(0, "repo", repo)
        if "created" in df:
            df["created"] = pd.to_datetime(df["created"], utc=True, errors="coerce")
        path = out_dir / table
        path.mkdir(exist_ok=True)
        df.to_parquet(path / f"{repo}_{part:03d}.parquet", index=False)


def extract(collection, out_dir, chunk=50_000):
    repo = collection.name
    issues, comments, changes = [], [], []
    part = n = 0
    for doc in collection.find({}, PROJECTION, batch_size=500):
        f = doc.get("fields", {})
        key = doc["key"]
        issues.append({
            "key": key,
            "project": f.get("project", {}).get("key"),
            "created": f.get("created"),
            "issuetype": name(f.get("issuetype")),
            "priority": name(f.get("priority")),
            "resolution": name(f.get("resolution")),
            "status": name(f.get("status")),
            "reporter": user(f.get("reporter")),
            "assignee": user(f.get("assignee")),
            "summary_words": words(f.get("summary")),
            "description_words": words(f.get("description")),
        })
        for c in f.get("comments") or []:
            comments.append({
                "key": key,
                "created": c.get("created"),
                "author": user(c.get("author")),
                "words": words(c.get("body")),
            })
        for h in (doc.get("changelog") or {}).get("histories") or []:
            for item in h.get("items") or []:
                field = item.get("field")
                if field not in KEPT_FIELDS:
                    continue
                before, after = item.get("fromString"), item.get("toString")
                if field in TEXT_FIELDS:
                    before, after = str(words(before)), str(words(after))
                changes.append({
                    "key": key,
                    "created": h.get("created"),
                    "author": user(h.get("author")),
                    "field": field,
                    "from": before,
                    "to": after,
                })
        if len(issues) == chunk:
            write(out_dir, repo, part, {"issues": issues, "comments": comments, "changes": changes})
            n += len(issues)
            part += 1
            issues, comments, changes = [], [], []
    if issues:
        write(out_dir, repo, part, {"issues": issues, "comments": comments, "changes": changes})
        n += len(issues)
    print(f"{repo}: {n} issues", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--uri", default="mongodb://127.0.0.1:27017")
    parser.add_argument("--db", default="JiraReposAnon")
    parser.add_argument("--out", default="data/raw")
    parser.add_argument("repos", nargs="*")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    db = MongoClient(args.uri)[args.db]
    for repo in args.repos or sorted(db.list_collection_names()):
        extract(db[repo], out_dir)


if __name__ == "__main__":
    main()
