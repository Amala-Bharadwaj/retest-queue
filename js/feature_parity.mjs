import { readFileSync } from "node:fs";
import { closeFeatures, historyRates } from "./features.js";

const DAY = 86400000;
const [modelPath = "results/model.json", dataPath = "data/feature_parity.json"] = process.argv.slice(2);
const model = JSON.parse(readFileSync(modelPath, "utf8"));
const { issues, closes } = JSON.parse(readFileSync(dataPath, "utf8"));
const byKey = new Map(issues.map((i) => [i.key, i]));
const workDone = new Set(model.categorical.resolution);

const rows = closes.map((p) => {
  const issue = byKey.get(p.key);
  return { p, js: closeFeatures(issue, issue.changelog.histories, issue.fields.comment.comments, p.closed) };
});
const past = rows
  .filter(({ p }) => workDone.has(String(p.resolution).trim().toLowerCase()))
  .map(({ p, js }) => ({ ...js, closed: p.closed, reopened: p.days_to_reopen !== null && p.days_to_reopen <= model.horizon_days }));

const names = [...model.numeric.map((f) => f.name), ...Object.keys(model.categorical)];
const mismatches = {};
for (const { p, js } of rows) {
  Object.assign(js, historyRates(model, js, p.closed, past));
  for (const name of names) {
    const same = typeof p[name] === "number"
      ? Math.abs(js[name] - p[name]) < 1e-9
      : String(js[name] ?? "") === String(p[name] ?? "");
    if (!same) (mismatches[name] ??= []).push({ key: p.key, closed: new Date(p.closed).toISOString(), js: js[name], python: p[name] });
  }
}
for (const [name, list] of Object.entries(mismatches)) console.log(name, list.length, JSON.stringify(list.slice(0, 3)));
console.log(`${rows.length} closes, ${names.length} features, ${Object.keys(mismatches).length} with mismatches`);
process.exit(Object.keys(mismatches).length ? 1 : 0);
