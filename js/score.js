export function featureVector(model, close) {
  const x = {};
  for (const f of model.numeric) {
    const v = Number(close[f.name] ?? 0);
    x[f.name] = f.transform === "log1p" ? Math.log1p(Math.max(v, 0)) : v;
  }
  for (const [field, levels] of Object.entries(model.categorical)) {
    const value = String(close[field] ?? "").trim().toLowerCase();
    const level = levels.includes(value) ? value : "other";
    for (const l of [...levels, "other"]) x[`${field}=${l}`] = l === level ? 1 : 0;
  }
  return x;
}

export function score(model, close, nReasons = 3) {
  const x = featureVector(model, close);
  let logit = model.intercept;
  const contributions = [];
  for (const name of model.features) {
    const c = model.coef[name] * ((x[name] - model.mean[name]) / model.scale[name]);
    logit += c;
    if (!name.includes("=") || x[name]) contributions.push({ name, contribution: c });
  }
  const reasons = contributions
    .filter((r) => r.contribution > 0)
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, nReasons)
    .map((r) => ({ ...r, text: model.reasons[r.name] ?? r.name }));
  return { probability: 1 / (1 + Math.exp(-logit)), logit, reasons };
}

export function rankForWeek(model, closes, k) {
  return closes
    .map((c) => ({ ...c, ...score(model, c) }))
    .sort((a, b) => b.logit - a.logit)
    .slice(0, k);
}
