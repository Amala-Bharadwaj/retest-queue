import { readFileSync } from "node:fs";
import { score } from "./score.js";

const [modelPath = "results/model.json", samplePath = "results/parity_sample.json"] = process.argv.slice(2);
const model = JSON.parse(readFileSync(modelPath, "utf8"));
const sample = JSON.parse(readFileSync(samplePath, "utf8"));

let worst = 0;
for (const row of sample) {
  worst = Math.max(worst, Math.abs(score(model, row).logit - row.python_logit));
}
console.log(`${sample.length} issues, largest logit difference ${worst.toExponential(2)}`);
process.exit(worst < 1e-6 ? 0 : 1);
