import { closesFromIssues, isWorkDone } from "./features.js";
import { model, scoreClose, summary } from "./model.js";
import { weekGraph } from "./graph.js";

const DAY = 86400000;
const HORIZON = model.horizon_days;
const BOOTSTRAP = 2000;
export const MAX_LIST = 20;
export const HISTORY_DAYS = 365 + HORIZON + 7;

const pct = (x) => `${Math.round(x * 100)}%`;

function weekStart(t) {
  const d = new Date(t);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY;
}

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function labelledWeeks(closes, now) {
  const weeks = new Map();
  for (const c of closes) {
    const week = weekStart(c.closed);
    const listAt = week + 7 * DAY;
    if (now - c.closed < (HORIZON + 7) * DAY) continue;
    if (c.reopenedAt !== null && c.reopenedAt <= listAt) continue;
    const reopened = c.reopenedAt !== null && c.reopenedAt - c.closed <= HORIZON * DAY;
    if (!weeks.has(week)) weeks.set(week, []);
    weeks.get(week).push({ reopened, logit: scoreClose(c).logit });
  }
  return [...weeks.values()].map((w) => w.sort((a, b) => b.logit - a.logit));
}

function backtest(weeks, k) {
  const rows = weeks
    .map((w) => {
      const r = w.filter((c) => c.reopened).length;
      const caught = w.slice(0, k).filter((c) => c.reopened).length;
      return [r, caught, (r * Math.min(k, w.length)) / w.length];
    })
    .filter(([r]) => r > 0);
  if (!rows.length) {
    return {
      k, weeks: 0, reopens: 0, beatsRandom: false,
      reason: `None of this project's Fixed or Done issues from the past year were reopened within ${HORIZON} days, so there is nothing to check the ranking against.`,
    };
  }
  const sum = (sample) => sample.reduce((s, row) => s.map((v, i) => v + row[i]), [0, 0, 0]);
  const [total, caught, expected] = sum(rows);
  const rand = random(k);
  const diffs = Array.from({ length: BOOTSTRAP }, () => {
    const [t, c, e] = sum(rows.map(() => rows[Math.floor(rand() * rows.length)]));
    return (c - e) / t;
  }).sort((a, b) => a - b);
  const lift = [percentile(diffs, 0.025), percentile(diffs, 0.975)];
  const result = {
    k, weeks: rows.length, reopens: total, recall: caught / total, randomRecall: expected / total,
    lift, beatsRandom: lift[0] > 0,
  };
  if (!result.beatsRandom) {
    result.reason = `Over ${rows.length} past weeks with reopens, a list of ${k} would have caught ${pct(result.recall)} of this project's ${total} reopens, against ${pct(result.randomRecall)} for a random pick of the same size. That difference could be zero, so no list is shown.`;
  }
  return result;
}

function heldOut(k) {
  const recall = summary[`pooled_recall@${k}`];
  if (recall === undefined) return null;
  return {
    recall,
    ci: summary[`pooled_recall_ci@${k}`],
    randomRecall: summary[`pooled_random_recall@${k}`],
    projects: summary.projects,
    projectsBeatingRandom: summary[`projects_beating_random@${k}`],
  };
}

function current(closes, now) {
  const latest = new Map();
  for (const c of closes.filter((c) => c.closed <= now)) {
    if (!latest.has(c.key) || latest.get(c.key).closed < c.closed) latest.set(c.key, c);
  }
  return [...latest.values()].filter(
    (c) => (c.reopenedAt === null || c.reopenedAt > now) && isWorkDone(c) && now - c.closed <= 7 * DAY);
}

export function buildQueue(issues, now = Date.now()) {
  const closes = closesFromIssues(issues);
  const weeks = labelledWeeks(closes.filter(isWorkDone), now);
  const candidates = current(closes, now);
  const items = candidates
    .map((c) => ({ key: c.key, summary: c.summary, closed: c.closed, ...scoreClose(c) }))
    .sort((a, b) => b.logit - a.logit)
    .slice(0, MAX_LIST)
    .map(({ key, summary, closed, reasons, probability }) => ({ key, summary, closed, probability, reasons: reasons.map((r) => r.text) }));
  const sizes = Array.from({ length: MAX_LIST }, (_, i) => i + 1);
  return {
    horizonDays: HORIZON,
    candidates: candidates.length,
    items,
    graph: weekGraph(issues, closes, items, now),
    byK: Object.fromEntries(sizes.map((k) => [k, { ...backtest(weeks, k), heldOut: heldOut(k) }])),
  };
}

export function queueFor(queue, k) {
  const size = Math.min(MAX_LIST, Math.max(1, Math.round(k) || 10));
  const check = queue.byK[size];
  return {
    listSize: size,
    closedLastWeek: queue.candidates,
    ownHistory: check,
    issues: check.beatsRandom ? queue.items.slice(0, size) : [],
  };
}
