import { isWorkDone } from "./features.js";
import { model } from "./model.js";

const DAY = 86400000;
const HORIZON = model.horizon_days * DAY;
const LINK = /^This issue (.+?) ([A-Za-z][A-Za-z0-9_]*-\d+)\s*$/;
const SHOWN = 6;
const empty = (v) => v == null || String(v).trim() === "";

function linksAt(issue, keys, resolvedAt, now) {
  const events = (issue.changelog?.histories ?? [])
    .flatMap((h) => h.items.filter((i) => i.field === "Link").flatMap((i) => {
      const at = Date.parse(h.created);
      return [[i.toString, true], [i.fromString, false]]
        .map(([text, added]) => [LINK.exec(text ?? ""), added])
        .filter(([m]) => m && keys.has(m[2]))
        .map(([m, added]) => ({ at, added, target: m[2], relation: m[1].toLowerCase() }));
    }))
    .filter((e) => e.at <= now)
    .sort((a, b) => a.at - b.at || b.added - a.added);
  const last = new Map();
  for (const e of events) last.set(e.target, e);
  return [...last.values()].filter((e) => e.added)
    .map(({ target, relation }) => ({ target, relation, open: !resolvedAt(target, now) }));
}

function resolutionState(issues) {
  const byKey = new Map(issues.map((issue) => [issue.key, (issue.changelog?.histories ?? [])
    .flatMap((h) => h.items.filter((i) => i.field === "resolution").map((i) => ({ at: Date.parse(h.created), resolved: !empty(i.toString) })))
    .sort((a, b) => a.at - b.at)]));
  return (key, now) => (byKey.get(key) ?? []).filter((e) => e.at <= now).at(-1)?.resolved ?? false;
}

/** The connected context of a week's list: each listed issue, the people and components it shares with past closes, and its links. */
export function weekGraph(issues, closes, items, now) {
  const keys = new Set(issues.map((i) => i.key));
  const byKey = new Map(issues.map((i) => [i.key, i]));
  const resolvedAt = resolutionState(issues);
  const done = closes.filter(isWorkDone);
  const nodes = new Map();
  const edges = [];
  const seen = new Set();
  const link = (edge) => {
    const id = `${edge.source}>${edge.target}>${edge.kind}`;
    if (!seen.has(id)) edges.push(edge);
    seen.add(id);
  };
  const add = (id, node) => nodes.set(id, { id, ...nodes.get(id), ...node });

  items.forEach((item, rank) => {
    const close = closes.find((c) => c.key === item.key && c.closed === item.closed);
    const id = `issue:${item.key}`;
    const reopened = close.reopenedAt !== null && close.reopenedAt - close.closed <= HORIZON;
    add(id, { kind: "listed", key: item.key, summary: item.summary, rank: rank + 1, reopenedLater: reopened });

    const groups = [
      ["assignee", close.assignee ? [close.assignee] : []],
      ["reporter", close.reporter ? [close.reporter] : []],
      ["component", close.components ?? []],
    ];
    for (const [role, values] of groups) {
      for (const value of values) {
        const past = done.filter((o) => o.closed + HORIZON <= close.closed
          && (role === "component" ? (o.components ?? []).includes(value) : o[role] === value));
        const back = past.filter((o) => o.reopenedAt !== null && o.reopenedAt - o.closed <= HORIZON)
          .sort((a, b) => b.closed - a.closed);
        const hub = `${role === "component" ? "component" : "person"}:${value}`;
        add(hub, { kind: role === "component" ? "component" : "person", name: role === "component" ? value : null });
        link({ source: id, target: hub, kind: role, past: past.length, reopened: back.length });
        for (const o of back.slice(0, SHOWN)) {
          const pid = `issue:${o.key}`;
          if (!nodes.has(pid)) add(pid, { kind: "past", key: o.key, summary: byKey.get(o.key)?.fields.summary });
          link({ source: hub, target: pid, kind: "reopened-before" });
        }
      }
    }
    for (const l of linksAt(byKey.get(item.key), keys, resolvedAt, now)) {
      const lid = `issue:${l.target}`;
      if (!nodes.has(lid)) add(lid, { kind: "linked", key: l.target, summary: byKey.get(l.target)?.fields.summary });
      link({ source: id, target: lid, kind: "link", relation: l.relation, open: l.open });
    }
  });

  const people = [...nodes.values()].filter((n) => n.kind === "person");
  people.forEach((n, i) => { n.name = `Person ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ""}`; });
  return { nodes: [...nodes.values()], edges };
}
