import Resolver from "@forge/resolver";
import { fetchProjectIssues } from "./jira.js";
import { HISTORY_DAYS, buildQueue, queueFor } from "./queue.js";

const PROJECT_KEY = /^[A-Z][A-Z0-9_]+$/;

async function queueForProject(projectKey) {
  if (!PROJECT_KEY.test(projectKey ?? "")) throw new Error(`Not a Jira project key: ${projectKey}`);
  return buildQueue(await fetchProjectIssues(projectKey, HISTORY_DAYS));
}

const resolver = new Resolver();

resolver.define("getQueue", ({ context }) => queueForProject(context.extension.project.key));

export const handler = resolver.getDefinitions();

export async function rovoQueue(payload) {
  const projectKey = payload.projectKey?.toUpperCase() ?? payload.context?.jira?.projectKey;
  return { projectKey, ...queueFor(await queueForProject(projectKey), payload.listSize ?? 5) };
}
