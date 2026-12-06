import model from "../../results/model.json";
import summary from "../../results/summary.json";
import { score } from "../../js/score.js";

export { model, summary };

export const scoreClose = (close) => score(model, close);
