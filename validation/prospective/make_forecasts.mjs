// Computes the frozen prospective forecasts (see PREREG_forecasts_20261125.md). Refuses to overwrite an existing result.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { normalise } from "../../src/pipeline.mjs";
import { buildState } from "../../src/codes.mjs";
import { askJev } from "../../src/jev.mjs";
import { features, predict, predictV3 } from "../../src/model.mjs";
import { rivalryFeatures } from "../../src/rivalry.mjs";
import { Budget } from "../../src/budget.mjs";

const here = f => new URL(f, import.meta.url);
const OUT = here("./forecasts_20261125.json");
if (existsSync(OUT)) throw new Error("forecasts already frozen; not recomputing");

const pairs = JSON.parse(readFileSync(here("./pairs.json"), "utf8"));
const budget = new Budget();
const r4 = x => Number(x.toFixed(4));
const rows = [];
for (const p of pairs) {
  for (const [trigger, triggr] of [["violent_act", "9"], ["show_of_force", "7"]]) {
    const { names, coded } = normalise({ ...p, triggr });
    const state = buildState(coded);
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await askJev(state, { budget }));
    const x = features(runs, coded.powdis);
    const riv = rivalryFeatures(names.defender, names.attacker, 2026);
    rows.push({ attacker: names.attacker, defender: names.defender, trigger, p_v3: r4(predictV3({ ...x, ...(riv.x || {}) }).p_war),
      p_v2: r4(predict(x).p_war), p_base: 0.193, rivalry_matched: riv.matched, jev_models: [...new Set(runs.map(r => r.model))],
      items: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, r4(v)])), state });
    const l = rows.at(-1);
    console.log(`${l.attacker} -> ${l.defender} ${trigger}: v3 ${l.p_v3} v2 ${l.p_v2}`);
  }
}
writeFileSync(OUT, JSON.stringify({ computed_at: new Date().toISOString(), rows }, null, 2) + "\n");
