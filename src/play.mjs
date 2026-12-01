// Play engine & signed ledger for the 3 tutorial-short games in /#play.
// Uses the real precomputed prospective forecasts (forecasts_20261125.json) and the real frozen v3 ordinal logit model (model_v3.json).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { predictV3 } from "./model.mjs";

const FORECASTS_URL = new URL("../validation/prospective/forecasts_20261125.json", import.meta.url);
const MODEL_V3_URL = new URL("./model/model_v3.json", import.meta.url);

const M3 = JSON.parse(readFileSync(MODEL_V3_URL, "utf8"));
const COL_INDEX = Object.fromEntries(M3.cols.map((c, i) => [c, i]));

const ROUTE_FLAVOR = {
  "China->Taiwan": "TSMC wafer carrier · Taiwan Strait",
  "China->Philippines": "LNG supply vessel · South China Sea",
  "China->India": "Rare-earth overland convoy · Himalayan corridor",
  "India->Pakistan": "Container feeder · Arabian Sea",
  "North Korea->South Korea": "Bulk grain freighter · Yellow Sea",
  "Israel->Iran": "Crude tanker · Strait of Hormuz",
  "Venezuela->Guyana": "Offshore rig supply · Essequibo shelf",
  "Ethiopia->Eritrea": "Red Sea container · Bab-el-Mandeb",
  "Azerbaijan->Armenia": "Pipeline equipment · South Caucasus",
  "Russia->Estonia": "Subsea fiber repair ship · Baltic Sea",
  "Turkey->Greece": "Aegean Ro-Ro ferry · Eastern Med",
  "Thailand->Cambodia": "Coastal freighter · Gulf of Thailand",
};

const CODE = {
  "China": "CHN", "Taiwan": "TWN", "Philippines": "PHL", "India": "IND",
  "Pakistan": "PAK", "North Korea": "PRK", "South Korea": "KOR", "Israel": "ISR",
  "Iran": "IRN", "Venezuela": "VEN", "Guyana": "GUY", "Ethiopia": "ETH",
  "Eritrea": "ERI", "Azerbaijan": "AZE", "Armenia": "ARM", "Russia": "RUS",
  "Estonia": "EST", "Turkey": "TUR", "Greece": "GRC", "Thailand": "THA", "Cambodia": "KHM",
};

export function loadCases() {
  const raw = JSON.parse(readFileSync(FORECASTS_URL, "utf8"));
  return (raw.rows || []).map((r, idx) => {
    const key = `${r.attacker}->${r.defender}`;
    const trigLabel = r.trigger === "violent_act" ? "border clash" : "drills";
    return {
      id: `${CODE[r.attacker] || r.attacker.slice(0, 3)}-${CODE[r.defender] || r.defender.slice(0, 3)}-${r.trigger}`,
      idx,
      attacker: r.attacker,
      defender: r.defender,
      attacker_code: CODE[r.attacker] || r.attacker.slice(0, 3).toUpperCase(),
      defender_code: CODE[r.defender] || r.defender.slice(0, 3).toUpperCase(),
      trigger: r.trigger,
      trigger_label: trigLabel,
      short_title: `${CODE[r.attacker] || r.attacker.slice(0, 3)}→${CODE[r.defender] || r.defender.slice(0, 3)} · ${trigLabel}`,
      route: ROUTE_FLAVOR[key] || `${r.attacker}–${r.defender} corridor`,
      p_v3: Number(r.p_v3),
      p_base: Number(r.p_base),
    };
  });
}

const LEVEL_MULT = { low: -1.5, mid: 0, high: 1.5 };

/**
 * Probes the real frozen v3 ordinal logit model with 4 qualitative levers.
 * Unspecified features are left null so predictV3 imputes them to the training mean.
 */
export function probeOracle(levers = {}) {
  const x = {};
  for (const k of ["J2", "J3", "J8", "J7"]) {
    const lvl = String(levers[k] || "mid").toLowerCase();
    if (!(lvl in LEVEL_MULT)) throw new PlayInputError(`invalid level for ${k}: ${lvl}`);
    const i = COL_INDEX[k];
    x[k] = M3.mu[i] + LEVEL_MULT[lvl] * M3.sd[i];
  }
  const out = predictV3(x);
  const p = out.p_war;
  const band = p >= 0.30 ? "HIGH" : p >= 0.18 ? "ELEVATED" : "LOW";
  return {
    p_war: Number(p.toFixed(4)),
    band,
    contributions_top: out.contributions.slice(0, 4),
  };
}

export const ORACLE_CHALLENGES = [
  {
    id: "raise_most",
    question: "Which lever pushes war probability UP the most when set to High?",
    options: [
      { key: "J2", label: "Defender's stakes" },
      { key: "J8", label: "Attacker's military quality" },
      { key: "J7", label: "Ruler's risk if defeated" },
    ],
    answer: "J2",
    explanation: "In model_v3.json, Defender's stakes (J2) has the largest positive weight (+0.444 per SD).",
  },
  {
    id: "counter_lower",
    question: "Which lever actually LOWERS war probability when raised to High?",
    options: [
      { key: "J2", label: "Defender's stakes" },
      { key: "J8", label: "Attacker's military quality" },
      { key: "J7", label: "Ruler's risk if defeated" },
    ],
    answer: "J8",
    explanation: "Attacker's military quality (J8) has a negative weight (-0.237) in model_v3.json: overwhelming capability often deters escalation.",
  },
  {
    id: "flat_lever",
    question: "Which lever barely moves the probability at all?",
    options: [
      { key: "J2", label: "Defender's stakes" },
      { key: "J8", label: "Attacker's military quality" },
      { key: "J7", label: "Ruler's risk if defeated" },
    ],
    answer: "J7",
    explanation: "Ruler's risk if defeated (J7) has a near-zero weight (+0.009) in the trained ordinal model.",
  },
];

export class PlayInputError extends Error {}

class FilePlayStore {
  constructor(path = process.env.PLAY_LEDGER_FILE || "play-ledger.json") { this.path = path; }
  async get() {
    if (!existsSync(this.path)) return { total_plays: 0, signed_count: 0, signed_runs: [] };
    try { return JSON.parse(readFileSync(this.path, "utf8")); }
    catch { return { total_plays: 0, signed_count: 0, signed_runs: [] }; }
  }
  async set(v) { writeFileSync(this.path, JSON.stringify(v, null, 1)); }
}

class RedisPlayStore {
  constructor(url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN, key = "escalation-ledger:plays") {
    this.url = url.replace(/\/$/, ""); this.token = token; this.key = key;
  }
  async #cmd(args) {
    const r = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10000),
    });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(`play store: ${d.error || r.status}`);
    return d.result;
  }
  async get() {
    const v = await this.#cmd(["GET", this.key]);
    return v ? JSON.parse(v) : { total_plays: 0, signed_count: 0, signed_runs: [] };
  }
  async set(v) { await this.#cmd(["SET", this.key, JSON.stringify(v)]); }
}

export const defaultPlayStore = () =>
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN ? new RedisPlayStore() : new FilePlayStore();

const VALID_GAMES = new Set(["underwriter", "sweeper", "oracle"]);

export class PlayLedger {
  constructor(store = defaultPlayStore()) {
    this.store = store;
    this.lock = Promise.resolve();
  }
  #exclusive(fn) { const p = this.lock.then(fn); this.lock = p.catch(() => {}); return p; }

  status() {
    return this.#exclusive(async () => {
      const l = await this.store.get();
      return {
        total_plays: Number(l.total_plays || 0),
        signed_count: Number(l.signed_count || 0),
        recent_signed: (l.signed_runs || []).slice(0, 20),
      };
    });
  }

  recordEvent({ game } = {}) {
    if (!VALID_GAMES.has(String(game || ""))) throw new PlayInputError(`invalid game: ${game}`);
    return this.#exclusive(async () => {
      const l = await this.store.get();
      l.total_plays = Number(l.total_plays || 0) + 1;
      await this.store.set(l);
      return { total_plays: l.total_plays };
    });
  }

  async sign({ handle, agreed, game, score_label, summary, telegraph_signal_hash } = {}) {
    if (agreed !== true) throw new PlayInputError("you must agree to the testnet terms & public ledger consent");
    const cleanHandle = String(handle || "").replace(/\s+/g, " ").trim();
    if (!cleanHandle || cleanHandle.length > 32) throw new PlayInputError("handle is required (1-32 characters)");
    const cleanGame = String(game || "");
    if (!VALID_GAMES.has(cleanGame)) throw new PlayInputError(`invalid game: ${game}`);
    const cleanScore = String(score_label || "").slice(0, 60).trim();
    const cleanSummary = String(summary || "").slice(0, 140).trim();
    const cleanSig = telegraph_signal_hash ? String(telegraph_signal_hash).slice(0, 80).trim() : null;
    const signed_at = new Date().toISOString();
    const payload = { handle: cleanHandle, game: cleanGame, score_label: cleanScore, signed_at, consent_version: "v1" };
    const record_hash = "0x" + createHash("sha256").update(JSON.stringify(payload)).digest("hex");

    const record = {
      record_hash,
      handle: cleanHandle,
      game: cleanGame,
      score_label: cleanScore,
      summary: cleanSummary,
      telegraph_signal_hash: cleanSig,
      signed_at,
      consent_version: "v1",
    };

    return this.#exclusive(async () => {
      const l = await this.store.get();
      l.signed_count = Number(l.signed_count || 0) + 1;
      l.signed_runs = [record, ...(l.signed_runs || [])].slice(0, 100);
      await this.store.set(l);
      return record;
    });
  }
}
