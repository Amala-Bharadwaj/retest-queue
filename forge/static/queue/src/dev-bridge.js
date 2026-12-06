import queue from "./dev-queue.json";

export const invoke = async () => queue;

export const view = {
  getContext: async () => ({ extension: { project: { key: "DELTASPIKE" } } }),
};

export const router = {
  open: async (url) => window.open(`https://issues.apache.org/jira${url}`, "_blank"),
};
