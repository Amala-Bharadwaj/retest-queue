"""Make one week's re-test list from a Relate store: history rates come from Cypher queries, scores from results/model.json.

Usage: python -m retest_queue.relate_queue --store store/deltaspike.rl --at 2016-06-06 [--k 10] [--json]
"""

import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import relate

from retest_queue.relate_store import DAY_MS, history_rates, linked_at

CANDIDATES = """
MATCH (c:Close {project: $project})-[:OF]->(i:Issue)
WHERE c.done AND c.at > $t - 7 * $day AND c.at <= $t AND (c.reopened_at IS NULL OR c.reopened_at > $t)
RETURN c AS close, i.key AS key, i.summary AS summary
ORDER BY c.at
"""

NEIGHBOURS = """
MATCH (c:Close {id: $id})-[:%s]->(hub:%s)
OPTIONAL MATCH (hub)<-[:%s]-(o:Close {project: c.project})-[:OF]->(i:Issue)
WHERE o.done AND o.known_at <= c.at
WITH hub, o, i ORDER BY o.at DESC
RETURN hub.%s AS hub, count(o) AS past, sum(o.y) AS reopened,
       [x IN collect(CASE WHEN o.y = 1 THEN i.key END) WHERE x IS NOT NULL][0..6] AS back
"""
ROLES = (("assignee", "ASSIGNEE", "Person", "id"), ("reporter", "REPORTER", "Person", "id"), ("component", "IN", "Component", "name"))

PEERS = """
MATCH (:Close {id: $id})-[:ASSIGNEE]->(p:Person)<-[:ASSIGNEE]-(o:Close)-[:OF]->(i:Issue)
WHERE o.done AND o.known_at <= $t AND o.y = 1
RETURN DISTINCT i.key AS key, i.summary AS summary
ORDER BY key DESC LIMIT 5
"""


def score(model, close):
    logit, parts = model["intercept"], []
    values = {}
    for f in model["numeric"]:
        v = float(close.get(f["name"]) or 0)
        values[f["name"]] = math.log1p(max(v, 0)) if f["transform"] == "log1p" else v
    for field, levels in model["categorical"].items():
        value = str(close.get(field) or "").strip().lower()
        level = value if value in levels else "other"
        for lv in levels + ["other"]:
            values[f"{field}={lv}"] = float(lv == level)
    for name in model["features"]:
        c = model["coef"][name] * (values[name] - model["mean"][name]) / model["scale"][name]
        logit += c
        if "=" not in name or values[name]:
            parts.append((c, name))
    reasons = [model["reasons"][n] for c, n in sorted(parts, reverse=True) if c > 0][:3]
    return logit, reasons


def week_graph(db, items, t):
    """The same connected-context graph as forge/src/graph.js, read from the store with Cypher."""
    nodes, edges = {}, []
    for rank, item in enumerate(items, 1):
        iid = f"issue:{item['key']}"
        nodes[iid] = {"id": iid, "kind": "listed", "key": item["key"], "rank": rank, "reopenedLater": item["reopened_within_30_days"]}
        for role, rel, label, prop in ROLES:
            for row in db.execute(NEIGHBOURS % (rel, label, rel, prop), {"id": item["close_id"]}):
                hub = f"{'component' if role == 'component' else 'person'}:{row['hub']}"
                nodes.setdefault(hub, {"id": hub, "kind": "component" if role == "component" else "person"})
                edges.append({"source": iid, "target": hub, "kind": role, "past": row["past"], "reopened": row["reopened"] or 0})
                for key in row["back"]:
                    nodes.setdefault(f"issue:{key}", {"id": f"issue:{key}", "kind": "past", "key": key})
                    edges.append({"source": hub, "target": f"issue:{key}", "kind": "reopened-before"})
        for link in item["linked"]:
            lid = f"issue:{link['target']}"
            nodes.setdefault(lid, {"id": lid, "kind": "linked", "key": link["target"]})
            edges.append({"source": iid, "target": lid, "kind": "link", "relation": link["relation"], "open": link["open"]})
    unique = {(e["source"], e["target"], e["kind"]): e for e in reversed(edges)}
    return {"nodes": list(nodes.values()), "edges": [e for e in edges if unique[(e["source"], e["target"], e["kind"])] is e]}


def week_list(db, model, project, t, k):
    rows = list(db.execute(CANDIDATES, {"project": project, "t": t, "day": DAY_MS}))
    out = []
    for row in rows:
        close = dict(row["close"]["properties"]) if "properties" in row["close"] else dict(row["close"])
        close.update(history_rates(db, close["id"], project, close["at"]))
        logit, reasons = score(model, close)
        out.append({
            "key": row["key"], "summary": row["summary"], "closed": close["at"], "close_id": close["id"],
            "probability": 1 / (1 + math.exp(-logit)), "reasons": reasons,
            "rates": {n: round(close[n], 4) for n in ("project_rate", "reporter_rate", "assignee_rate", "component_rate")},
            "linked": linked_at(db, row["key"], t),
            "assignee_reopened": list(db.execute(PEERS, {"id": close["id"], "t": t})),
            "reopened_within_30_days": bool(close["y"]),
        })
    out.sort(key=lambda r: -r["probability"])
    return {"project": project, "list_made_at": t, "candidates": len(out), "items": out[:k]}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--store", default="store/deltaspike.rl")
    parser.add_argument("--project", default="DELTASPIKE")
    parser.add_argument("--at", default="2016-06-06", help="list time, a UTC date (the Monday after the week)")
    parser.add_argument("--k", type=int, default=10)
    parser.add_argument("--model", default="results/model.json")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--graph", help="also write the week's connected-context graph to this JSON file")
    args = parser.parse_args()

    db = relate.connect(args.store)
    model = json.loads(Path(args.model).read_text())
    t = int(datetime.fromisoformat(args.at).replace(tzinfo=timezone.utc).timestamp() * 1000)
    result = week_list(db, model, args.project, t, args.k)
    if args.graph:
        Path(args.graph).write_text(json.dumps(week_graph(db, week_list(db, model, args.project, t, 20)["items"], t), indent=1))
    if args.json:
        print(json.dumps(result, indent=1))
        return
    print(f"{args.project}: {result['candidates']} issues closed as done in the week before {args.at}; top {len(result['items'])}")
    for n, item in enumerate(result["items"], 1):
        print(f"\n{n:2d}. {item['key']}  {item['probability']:.0%}  {item['summary']}")
        print(f"    why: {'; '.join(item['reasons'])}")
        for link in item["linked"]:
            state = "still open" if link["open"] else "resolved"
            print(f"    linked: {link['relation']} {link['target']} ({state})")
        if item["assignee_reopened"]:
            print(f"    assignee's reopened issues: {', '.join(p['key'] for p in item['assignee_reopened'])}")
        print(f"    reopened within 30 days (known afterwards): {'yes' if item['reopened_within_30_days'] else 'no'}")


if __name__ == "__main__":
    main()
