import demo from "./dev-demo.json";
import empty from "./dev-empty.json";

export const invoke = async (name) => (name === "getDemoQueue" ? demo : empty);

export const view = {
  getContext: async () => ({ extension: { project: { key: "QA" } } }),
};

export const router = {
  open: async (url) => window.open(url, "_blank"),
};
