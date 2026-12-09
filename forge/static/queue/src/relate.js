import init, { RelateDb } from "@relate/relate-wasm";
import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url";

const neighbours = (rel, label, prop) => `MATCH (c:Close {id: $id})-[:${rel}]->(hub:${label})
OPTIONAL MATCH (hub)<-[:${rel}]-(o:Close {project: c.project})-[:OF]->(i:Issue)
WHERE o.done AND o.known_at <= c.at
WITH hub, o, i ORDER BY o.at DESC
RETURN hub.${prop} AS hub, count(o) AS past, sum(o.y) AS reopened,
       [x IN collect(CASE WHEN o.y = 1 THEN i.key END) WHERE x IS NOT NULL][0..6] AS back`;

export const ROLES = [
  { role: "assignee", query: neighbours("ASSIGNEE", "Person", "id") },
  { role: "reporter", query: neighbours("REPORTER", "Person", "id") },
  { role: "component", query: neighbours("IN", "Component", "name") },
];

export const OUTCOME = "MATCH (c:Close {id: $id}) RETURN c.y AS reopened";

export const LINKED_AT = `MATCH (i:Issue {key: $key})-[l:LINK_EVENT]->(t:Issue)
WHERE l.at <= $t
WITH t, l ORDER BY l.at, l.ord
WITH t, last(collect(l)) AS l
WHERE l.added
OPTIONAL MATCH (t)-[:HAD]->(e:Event)
WHERE e.kind IN ['resolved', 'unresolved'] AND e.at <= $t
WITH t, l, e ORDER BY e.at
WITH t, l, last(collect(e.kind)) AS state
RETURN t.key AS target, l.relation AS relation, coalesce(state, 'none') <> 'resolved' AS open`;

function run(db, query, params) {
  const envelope = JSON.parse(db.execute(query, JSON.stringify(params)));
  if (envelope.error) throw new Error(envelope.error);
  return envelope;
}

let store;

/** Load the DeltaSpike graph into an in-memory Relate database running in this page. */
export function openStore(seedUrl) {
  store ??= (async () => {
    const started = performance.now();
    await init(wasmUrl);
    const db = new RelateDb();
    const seed = await (await fetch(seedUrl)).json();
    for (const { query, rows } of seed) {
      for (let i = 0; i < rows.length; i += 2000) run(db, query, { rows: rows.slice(i, i + 2000) });
    }
    const nodes = run(db, "MATCH (n) RETURN count(n) AS n", {}).rows[0].n;
    const relationships = run(db, "MATCH ()-[r]->() RETURN count(r) AS n", {}).rows[0].n;
    return { db, nodes, relationships, loadMs: performance.now() - started };
  })();
  return store;
}

/** The week's connected-context graph, read from Relate with Cypher; mirrors forge/src/graph.js. */
export function weekGraph({ db }, items, now) {
  const nodes = new Map();
  const edges = [];
  const seen = new Set();
  const trace = {};
  const add = (id, node) => nodes.set(id, { id, ...nodes.get(id), ...node });
  const link = (edge) => {
    const id = `${edge.source}>${edge.target}>${edge.kind}`;
    if (!seen.has(id)) edges.push(edge);
    seen.add(id);
  };

  items.forEach((item, rank) => {
    const id = `issue:${item.key}`;
    const params = { id: `${item.key}@${item.closed}` };
    const calls = [];
    const outcome = run(db, OUTCOME, params);
    calls.push({ label: "What happened next", query: OUTCOME, params, rows: outcome.rows.length, ms: outcome.elapsed_ms });
    add(id, { kind: "listed", key: item.key, summary: item.summary, rank: rank + 1, reopenedLater: outcome.rows[0]?.reopened === 1 });

    for (const { role, query } of ROLES) {
      const result = run(db, query, params);
      calls.push({ label: `${role[0].toUpperCase()}${role.slice(1)} history`, query, params, rows: result.rows.length, ms: result.elapsed_ms });
      for (const row of result.rows) {
        const hub = `${role === "component" ? "component" : "person"}:${row.hub}`;
        add(hub, { kind: role === "component" ? "component" : "person", name: role === "component" ? row.hub : null });
        link({ source: id, target: hub, kind: role, past: row.past, reopened: row.reopened ?? 0 });
        for (const key of row.back) {
          if (!nodes.has(`issue:${key}`)) add(`issue:${key}`, { kind: "past", key });
          link({ source: hub, target: `issue:${key}`, kind: "reopened-before" });
        }
      }
    }

    const linkParams = { key: item.key, t: now };
    const linked = run(db, LINKED_AT, linkParams);
    calls.push({ label: "Linked issues", query: LINKED_AT, params: linkParams, rows: linked.rows.length, ms: linked.elapsed_ms });
    for (const row of linked.rows) {
      const lid = `issue:${row.target}`;
      if (!nodes.has(lid)) add(lid, { kind: "linked", key: row.target });
      link({ source: id, target: lid, kind: "link", relation: row.relation, open: row.open });
    }
    trace[item.key] = calls;
  });

  [...nodes.values()].filter((n) => n.kind === "person").forEach((n, i) => {
    n.name = `Person ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ""}`;
  });
  return { nodes: [...nodes.values()], edges, trace };
}

/** Whether two week graphs have the same nodes and the same connections. */
export function sameGraph(a, b) {
  const edgeKey = (e) => [e.source, e.target, e.kind, e.past, e.reopened, e.relation, e.open].join("|");
  const nodeKey = (n) => [n.id, n.kind, n.rank ?? "", Boolean(n.reopenedLater), n.name ?? ""].join("|");
  const same = (x, y) => x.length === y.length && x.every((v) => y.includes(v));
  return same(a.nodes.map(nodeKey), b.nodes.map(nodeKey)) && same(a.edges.map(edgeKey), b.edges.map(edgeKey));
}
