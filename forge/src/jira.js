import { asUser, route } from "@forge/api";

const FIELDS = "created,summary,description,issuetype,priority,reporter,assignee,components,resolution,comment";
const MAX_ISSUES = 1000;

async function get(path) {
  const res = await asUser().requestJira(path, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Jira returned ${res.status} for ${path}`);
  return res.json();
}

async function rest(path, have, total, list) {
  const items = [...have];
  while (items.length < total) {
    const page = await get(path(items.length));
    const next = page[list] ?? [];
    if (!next.length) break;
    items.push(...next);
  }
  return items;
}

async function complete(issue) {
  const log = issue.changelog;
  if (log && log.total > log.histories.length) {
    log.histories = await rest(
      (startAt) => route`/rest/api/2/issue/${issue.key}/changelog?startAt=${startAt}&maxResults=100`,
      [], log.total, "values");
  }
  const comment = issue.fields.comment;
  if (comment && comment.total > comment.comments.length) {
    comment.comments = await rest(
      (startAt) => route`/rest/api/2/issue/${issue.key}/comment?startAt=${startAt}&maxResults=100`,
      comment.comments, comment.total, "comments");
  }
  return issue;
}

export async function fetchProjectIssues(projectKey, days) {
  const jql = `project = "${projectKey}" AND updated >= -${days}d ORDER BY updated DESC`;
  const issues = [];
  const params = new URLSearchParams({ jql, fields: FIELDS, expand: "changelog", maxResults: "100" });
  do {
    const page = await get(route`/rest/api/2/search/jql?${params}`);
    issues.push(...page.issues);
    params.set("nextPageToken", page.nextPageToken ?? "");
  } while (params.get("nextPageToken") && issues.length < MAX_ISSUES);
  return Promise.all(issues.slice(0, MAX_ISSUES).map(complete));
}
