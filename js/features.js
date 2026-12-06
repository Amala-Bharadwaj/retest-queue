const DAY = 86400000;
const KEPT = new Set([
  "status", "resolution", "assignee", "priority", "issuetype", "summary",
  "description", "Link", "Attachment", "Fix Version", "Version", "Component",
]);
const REOPEN_STATUSES = new Set(["reopened", "reopen", "re-opened"]);

const words = (text) => (text ? String(text).split(/\s+/).filter(Boolean).length : 0);

function plainText(value) {
  if (!value || typeof value === "string") return value ?? "";
  if (value.text) return value.text;
  return (value.content ?? []).map(plainText).join(" ");
}

function changeItems(histories) {
  return histories
    .flatMap((h) => h.items.map((i) => ({ ...i, at: Date.parse(h.created), author: h.author?.accountId })))
    .filter((i) => KEPT.has(i.field))
    .sort((a, b) => a.at - b.at);
}

function valueAtClose(items, field, closed, current) {
  const later = items.find((i) => i.field === field && i.at > closed);
  return later ? later.fromString : current;
}

function componentsAtClose(items, closed) {
  const events = items
    .filter((i) => i.field === "Component")
    .flatMap((i) => [
      ...(i.toString != null ? [{ name: i.toString, added: true, at: i.at }] : []),
      ...(i.fromString != null ? [{ name: i.fromString, added: false, at: i.at }] : []),
    ]);
  const present = new Set();
  for (const name of new Set(events.map((e) => e.name))) {
    const own = events.filter((e) => e.name === name);
    const lastBefore = own.filter((e) => e.at <= closed).at(-1);
    const firstAfter = own.find((e) => e.at > closed);
    if (lastBefore?.added || firstAfter?.added === false) present.add(name);
  }
  return [...present];
}

/** Features of the close at `closed` (ms), from a Jira issue fetched with expand=changelog and its comments. */
export function closeFeatures(issue, histories, comments, closed) {
  const f = issue.fields;
  const items = changeItems(histories);
  const before = items.filter((i) => i.at <= closed);
  const close = before.filter((i) => i.field === "resolution" && i.at === closed).at(-1);
  const created = Date.parse(f.created);
  const quietBefore = closed - 10 * 60000;
  const weekAgo = closed - 7 * DAY;
  const commentTimes = comments.map((c) => Date.parse(c.created));
  const inWeek = (t) => t > weekAgo && t <= quietBefore;
  const count = (field) => before.filter((i) => i.field === field).length;

  const activity = [...items.map((i) => i.at), ...commentTimes].filter((t) => t <= quietBefore);
  const lastActivity = activity.length ? Math.max(...activity) : created;
  const people = new Set([
    ...items.filter((i) => i.at < closed).map((i) => i.author),
    ...comments.filter((c) => Date.parse(c.created) < closed).map((c) => c.author?.accountId),
  ]);
  const reopens = new Set(items
    .filter((i) => i.at <= closed && ((i.field === "resolution" && i.fromString && !i.toString)
      || (i.field === "status" && REOPEN_STATUSES.has(String(i.toString).toLowerCase()))))
    .map((i) => i.at));
  const assigneeMoves = items.filter((i) => i.field === "assignee");
  const lastMove = assigneeMoves.filter((i) => i.at <= closed).at(-1);
  const nextMove = assigneeMoves.find((i) => i.at > closed);

  return {
    issuetype: valueAtClose(items, "issuetype", closed, f.issuetype?.name),
    priority: valueAtClose(items, "priority", closed, f.priority?.name),
    resolution: close?.toString ?? f.resolution?.name,
    days_open: (closed - created) / DAY,
    days_idle: Math.max(0, (closed - lastActivity) / DAY),
    prior_reopens: reopens.size,
    comments: commentTimes.filter((t) => t <= closed).length,
    comment_words: comments.filter((c) => Date.parse(c.created) <= closed)
      .reduce((n, c) => n + words(plainText(c.body)), 0),
    people: people.size,
    status_changes: count("status"),
    assignee_changes: count("assignee"),
    attachments: count("Attachment"),
    links: count("Link"),
    fix_version_changes: count("Fix Version"),
    summary_words: words(valueAtClose(items, "summary", closed, f.summary)),
    description_words: words(valueAtClose(items, "description", closed, plainText(f.description))),
    field_changes: before.length,
    comments_7d: commentTimes.filter(inWeek).length,
    status_changes_7d: items.filter((i) => i.field === "status" && inWeek(i.at)).length,
    field_changes_7d: items.filter((i) => inWeek(i.at)).length,
    resolver_is_reporter: close?.author && close.author === f.reporter?.accountId ? 1 : 0,
    closed_weekend: [0, 6].includes(new Date(closed).getUTCDay()) ? 1 : 0,
    reporter: f.reporter?.accountId ?? null,
    assignee: lastMove ? lastMove.to : nextMove ? nextMove.from : f.assignee?.accountId ?? null,
    components: componentsAtClose(items, closed),
  };
}

/**
 * Past reopen rates for a close, from earlier work-done closes in the same project.
 * Each past close is {closed, reopened, reporter, assignee, components}; only those whose
 * 30-day outcome was known by `closed` are used.
 */
export function historyRates(model, close, closed, pastCloses) {
  const { smoothing, global_rate: globalRate, project_window_days: windowDays } = model.history;
  const known = pastCloses.filter((p) => p.closed + model.horizon_days * DAY <= closed);
  const rate = (rows, prior) => (rows.filter((p) => p.reopened).length + smoothing * prior) / (rows.length + smoothing);
  const project = rate(known.filter((p) => p.closed + model.horizon_days * DAY > closed - windowDays * DAY), globalRate);
  const componentRates = close.components.map((c) => rate(known.filter((p) => p.components.includes(c)), project));
  return {
    project_rate: project,
    reporter_rate: close.reporter ? rate(known.filter((p) => p.reporter === close.reporter), project) : project,
    assignee_rate: close.assignee ? rate(known.filter((p) => p.assignee === close.assignee), project) : project,
    component_rate: componentRates.length ? Math.max(...componentRates) : project,
  };
}
