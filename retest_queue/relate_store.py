"""Load Jira issues (REST API shape) and their closes into a Relate graph store, and read model features from it.

The history rates (project, reporter, assignee, component) and the linked-issue features are Cypher queries on the store.

Usage: python -m retest_queue.relate_store <issues.json> <store path, e.g. store/deltaspike.rl> [--closes data/closes.parquet]
"""

import argparse
import json
import re
from datetime import datetime
from pathlib import Path

import relate

import pandas as pd

from retest_queue.features import GLOBAL_RATE, HORIZON_DAYS, REOPEN_STATUSES, SMOOTHING, WORK_DONE
from retest_queue.graph import LINK, RECENT_DAYS, WAITING_ON

DAY_MS = 86_400_000
ISSUE_FEATURES = ["days_open", "days_idle", "prior_reopens", "comments", "comment_words", "people", "status_changes",
                  "assignee_changes", "attachments", "links", "fix_version_changes", "summary_words", "description_words",
                  "field_changes", "comments_7d", "status_changes_7d", "field_changes_7d", "resolver_is_reporter",
                  "closed_weekend", "issuetype", "priority"]

SCHEMA = [
    "UNWIND $rows AS r CREATE (:Issue {key: r.key, project: r.project, summary: r.summary, type: r.type, "
    "priority: r.priority, created: r.created})",
    "UNWIND $rows AS r MERGE (:Person {id: r.id})",
    "UNWIND $rows AS r MERGE (:Component {name: r.name})",
    "UNWIND $rows AS r MATCH (i:Issue {key: r.key}), (p:Person {id: r.person}) CREATE (i)-[:REPORTED_BY]->(p)",
    "UNWIND $rows AS r MATCH (i:Issue {key: r.key}), (p:Person {id: r.person}) CREATE (i)-[:ASSIGNED_TO]->(p)",
    "UNWIND $rows AS r MATCH (i:Issue {key: r.key}), (c:Component {name: r.name}) CREATE (i)-[:IN]->(c)",
    "UNWIND $rows AS r MATCH (a:Issue {key: r.key}), (b:Issue {key: r.target}) "
    "CREATE (a)-[:LINK_EVENT {at: r.at, ord: r.ord, added: r.added, relation: r.relation}]->(b)",
    "UNWIND $rows AS r MATCH (i:Issue {key: r.key}) CREATE (i)-[:HAD]->(:Event {kind: r.kind, at: r.at})",
]

CLOSES = [
    "UNWIND $rows AS r MERGE (:Person {id: r.id})",
    "UNWIND $rows AS r MERGE (:Component {name: r.name})",
    "UNWIND $rows AS r MATCH (i:Issue {key: r.key}) CREATE (i)<-[:OF]-(c:Close {id: r.id, project: r.project, at: r.at, "
    "known_at: r.known_at, done: r.done, y: r.y, resolution: r.resolution, reopened_at: r.reopened_at}) SET c += r.features",
    "UNWIND $rows AS r MATCH (c:Close {id: r.id}), (p:Person {id: r.person}) CREATE (c)-[:REPORTER]->(p)",
    "UNWIND $rows AS r MATCH (c:Close {id: r.id}), (p:Person {id: r.person}) CREATE (c)-[:ASSIGNEE]->(p)",
    "UNWIND $rows AS r MATCH (c:Close {id: r.id}), (m:Component {name: r.name}) CREATE (c)-[:IN]->(m)",
]

PAST = "o.done AND o.known_at <= $t"
PROJECT_HISTORY = f"MATCH (o:Close {{project: $project}}) WHERE {PAST} AND o.known_at > $t - $year RETURN count(o) AS n, sum(o.y) AS r"
PERSON_HISTORY = f"MATCH (:Close {{id: $id}})-[:{{role}}]->(p:Person)<-[:{{role}}]-(o:Close {{project: $project}}) WHERE {PAST} RETURN count(o) AS n, sum(o.y) AS r"
COMPONENT_HISTORY = (f"MATCH (:Close {{id: $id}})-[:IN]->(m:Component) OPTIONAL MATCH (m)<-[:IN]-(o:Close {{project: $project}}) "
                     f"WHERE {PAST} RETURN m.name AS component, count(o) AS n, sum(o.y) AS r")

LINKED_AT = """
MATCH (i:Issue {key: $key})-[l:LINK_EVENT]->(t:Issue)
WHERE l.at <= $t
WITH t, l ORDER BY l.at, l.ord
WITH t, last(collect(l)) AS l
WHERE l.added
OPTIONAL MATCH (t)-[:HAD]->(e:Event)
WHERE e.kind IN ['resolved', 'unresolved'] AND e.at <= $t
WITH t, l, e ORDER BY e.at
WITH t, l, last(collect(e.kind)) AS state
OPTIONAL MATCH (t)-[:HAD]->(r:Event {kind: 'reopened'})
WHERE r.at <= $t AND r.at > $t - $recent
RETURN t.key AS target, t.summary AS summary, l.relation AS relation,
       coalesce(state, 'none') <> 'resolved' AS open, count(r) > 0 AS reopened_recent
"""


def ms(stamp):
    return int(datetime.fromisoformat(stamp).timestamp() * 1000)


def rows(issues):
    keys = {i["key"] for i in issues}
    out = {name: [] for name in ("issues", "people", "components", "reported", "assigned", "in", "links", "events")}
    order = 0
    for issue in issues:
        f = issue["fields"]
        out["issues"].append({"key": issue["key"], "project": issue["key"].rsplit("-", 1)[0], "summary": f.get("summary"),
                              "type": (f.get("issuetype") or {}).get("name"), "priority": (f.get("priority") or {}).get("name"),
                              "created": ms(f["created"])})
        for role, field in (("reported", "reporter"), ("assigned", "assignee")):
            if f.get(field):
                out["people"].append({"id": f[field]["accountId"]})
                out[role].append({"key": issue["key"], "person": f[field]["accountId"]})
        for c in f.get("components") or []:
            out["components"].append({"name": c["name"]})
            out["in"].append({"key": issue["key"], "name": c["name"]})

        link_events = []
        for h in issue["changelog"]["histories"]:
            at = ms(h["created"])
            for it in h["items"]:
                field, before, after = it["field"], it.get("fromString"), it.get("toString")
                if field == "Link":
                    for text, added in ((after, True), (before, False)):
                        m = re.match(LINK, text or "")
                        if m and m[2] in keys:
                            link_events.append((at, not added, m[2], m[1].lower(), added))
                elif field == "resolution":
                    if (after or "").strip():
                        out["events"].append({"key": issue["key"], "kind": "resolved", "at": at})
                    else:
                        out["events"].append({"key": issue["key"], "kind": "unresolved", "at": at})
                        if (before or "").strip():
                            out["events"].append({"key": issue["key"], "kind": "reopened", "at": at})
                elif field == "status" and (after or "").lower() in REOPEN_STATUSES:
                    out["events"].append({"key": issue["key"], "kind": "reopened", "at": at})
        for at, _, target, relation, added in sorted(link_events, key=lambda e: (e[0], e[1])):
            out["links"].append({"key": issue["key"], "target": target, "relation": relation, "added": added,
                                 "at": at, "ord": order})
            order += 1
    return out


def build(issues, path):
    if path != ":memory:" and Path(path).exists():
        raise FileExistsError(f"{path} already exists; delete it to rebuild")
    db = relate.connect(path)
    r = rows(issues)
    batches = [r["issues"], r["people"], r["components"], r["reported"], r["assigned"], r["in"], r["links"], r["events"]]
    for query, batch in zip(SCHEMA, batches):
        for start in range(0, len(batch), 2000):
            db.execute(query, {"rows": batch[start:start + 2000]})
    return db


def close_rows(closes):
    closes = closes.reset_index(drop=True)
    at = (closes.closed.astype("int64") // 1_000_000).astype(int)
    out = {"people": [], "components": [], "closes": [], "reporter": [], "assignee": [], "in": []}
    seen = set()
    for i, c in closes.iterrows():
        cid = f"{c.key}@{at[i]}"
        while cid in seen:
            cid += "+"
        seen.add(cid)
        out["closes"].append({"id": cid, "key": c.key, "project": c.project, "at": int(at[i]),
                              "known_at": int(at[i]) + HORIZON_DAYS * DAY_MS,
                              "done": str(c.resolution).strip().lower() in WORK_DONE,
                              "y": int(c.days_to_reopen <= HORIZON_DAYS), "resolution": c.resolution,
                              "reopened_at": None if pd.isna(c.days_to_reopen) else int(at[i] + c.days_to_reopen * DAY_MS),
                              "features": {f: (None if pd.isna(c[f]) else c[f].item() if hasattr(c[f], "item") else c[f])
                                           for f in ISSUE_FEATURES}})
        for role in ("reporter", "assignee"):
            if isinstance(c[role], str) and c[role]:
                out["people"].append({"id": c[role]})
                out[role].append({"id": cid, "person": c[role]})
        for name in (c.components or "").split("|"):
            if name:
                out["components"].append({"name": name})
                out["in"].append({"id": cid, "name": name})
    return out


def add_closes(db, closes):
    r = close_rows(closes)
    for query, batch in zip(CLOSES, [r["people"], r["components"], r["closes"], r["reporter"], r["assignee"], r["in"]]):
        for start in range(0, len(batch), 2000):
            db.execute(query, {"rows": batch[start:start + 2000]})


def smoothed(n, r, prior):
    return (r + SMOOTHING * prior) / (n + SMOOTHING)


def history_rates(db, close_id, project, t):
    """Past 30-day reopen rates of the project, reporter, assignee and components, from outcomes known at time t (ms)."""
    args = {"id": close_id, "project": project, "t": int(t), "year": 365 * DAY_MS}
    p = next(iter(db.execute(PROJECT_HISTORY, args)))
    project_rate = smoothed(p["n"], p["r"] or 0, GLOBAL_RATE)
    rates = {"project_rate": project_rate}
    for role in ("reporter", "assignee"):
        rows = list(db.execute(PERSON_HISTORY.replace("{role}", role.upper()), args))
        n = rows[0]["n"] if rows else 0
        rates[f"{role}_rate"] = smoothed(n, (rows[0]["r"] or 0) if rows else 0, project_rate)
    comps = list(db.execute(COMPONENT_HISTORY, args))
    rates["component_rate"] = max((smoothed(c["n"], c["r"] or 0, project_rate) for c in comps), default=project_rate)
    return rates


def linked_at(db, key, t):
    """The issues `key` is linked to at time t (ms), with whether each was open and recently reopened."""
    return list(db.execute(LINKED_AT, {"key": key, "t": int(t), "recent": (RECENT_DAYS + 1) * DAY_MS}))


def graph_features(db, key, t):
    links = linked_at(db, key, t)
    return {
        "linked_open": sum(l["open"] for l in links),
        "linked_waiting_open": sum(l["open"] and l["relation"] in WAITING_ON for l in links),
        "linked_reopened_recent": sum(l["reopened_recent"] for l in links),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("issues", help="JSON with an 'issues' list in Jira REST shape, with changelogs")
    parser.add_argument("store")
    parser.add_argument("--closes", default="data/closes.parquet")
    parser.add_argument("--repo", default="Apache")
    parser.add_argument("--seed", help="instead of building a store, write the load statements and rows as JSON for the browser")
    args = parser.parse_args()
    data = json.loads(Path(args.issues).read_text(encoding="utf-8"))
    if args.seed:
        closes = pd.read_parquet(args.closes, filters=[("repo", "==", args.repo), ("project", "==", data.get("project", ""))])
        r = rows(data["issues"])
        c = close_rows(closes[closes.key.isin({i["key"] for i in data["issues"]})])
        for row in c["closes"]:
            row["features"] = {}
        batches = [r["issues"], r["people"], r["components"], r["reported"], r["assigned"], r["in"], r["links"], r["events"],
                   c["people"], c["components"], c["closes"], c["reporter"], c["assignee"], c["in"]]
        seed = [{"query": q, "rows": b} for q, b in zip(SCHEMA + CLOSES, batches)]
        Path(args.seed).write_text(json.dumps(seed, separators=(",", ":")), encoding="utf-8")
        print(args.seed, sum(len(b) for b in batches), "rows")
        return
    db = build(data["issues"], args.store)
    closes = pd.read_parquet(args.closes, filters=[("repo", "==", args.repo), ("project", "==", data.get("project", ""))])
    add_closes(db, closes[closes.key.isin({i["key"] for i in data["issues"]})])
    counts = list(db.execute("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n ORDER BY label"))
    print(args.store, {c["label"]: c["n"] for c in counts})


if __name__ == "__main__":
    main()
