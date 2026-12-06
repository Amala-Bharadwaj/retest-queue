import { closeFeatures, historyRates } from "../../js/features.js";
import { model } from "./model.js";

const DAY = 86400000;
const REOPEN_STATUSES = new Set(["reopened", "reopen", "re-opened"]);
const WORK_DONE = new Set(["fixed", "done", "complete", "implemented", "resolved", "partially completed"]);

const empty = (v) => v == null || String(v).trim() === "";

export function isWorkDone(close) {
  return WORK_DONE.has(String(close.resolution).trim().toLowerCase());
}

function closeTimes(histories) {
  const items = histories.flatMap((h) => h.items.map((i) => ({ ...i, at: Date.parse(h.created) })));
  const resolution = items.filter((i) => i.field === "resolution");
  const reopens = [
    ...resolution.filter((i) => !empty(i.fromString) && empty(i.toString)),
    ...items.filter((i) => i.field === "status" && REOPEN_STATUSES.has(String(i.toString).toLowerCase())),
  ].map((i) => i.at);
  return resolution
    .filter((i) => empty(i.fromString) && !empty(i.toString))
    .map(({ at }) => {
      const reopenedAt = Math.min(...reopens.filter((t) => t > at));
      return { closed: at, reopenedAt: Number.isFinite(reopenedAt) ? reopenedAt : null };
    });
}

export function closesFromIssues(issues) {
  const rows = issues.flatMap((issue) => {
    const histories = issue.changelog?.histories ?? [];
    const comments = issue.fields.comment?.comments ?? [];
    return closeTimes(histories).map(({ closed, reopenedAt }) => ({
      key: issue.key,
      summary: issue.fields.summary,
      closed,
      reopenedAt,
      ...closeFeatures(issue, histories, comments, closed),
    }));
  });
  const past = rows.filter(isWorkDone).map((r) => ({
    closed: r.closed,
    reopened: r.reopenedAt !== null && r.reopenedAt - r.closed <= model.horizon_days * DAY,
    reporter: r.reporter,
    assignee: r.assignee,
    components: r.components,
  }));
  return rows.map((r) => ({ ...r, ...historyRates(model, r, r.closed, past) }));
}
