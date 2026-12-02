#!/usr/bin/env node
// Zero-dependency CLI for Escalation Ledger (Node 20+).
// Usage: node bin/escalation-cli.mjs <status|cases|oracle|assess> [options]

const argv = process.argv.slice(2);
if (!argv.length || argv.includes("--help") || argv.includes("-h")) {
  console.log(`Escalation Ledger CLI
Usage:
  escalation-ledger status [--url <base>] [--json]
  escalation-ledger cases [--url <base>] [--json]
  escalation-ledger oracle [--J2 low|mid|high] [--J8 low|mid|high] [--J7 low|mid|high] [--url <base>] [--json]
  escalation-ledger assess <attacker> <defender> [--topic "..."] [--url <base>] [--api-key <key>] [--json]

Env: ESCALATION_URL (default https://escalation-ledger.onrender.com), ESCALATION_API_KEY`);
  process.exit(0);
}

const opt = (flag, def = "") => {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : def;
};
const has = flag => argv.includes(flag);
const base = (opt("--url", process.env.ESCALATION_URL || "https://escalation-ledger.onrender.com")).replace(/\/$/, "");
const apiKey = opt("--api-key", process.env.ESCALATION_API_KEY || "");
const asJson = has("--json");

const pos = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith("--")) { if (argv[i] !== "--json" && argv[i + 1] && !argv[i + 1].startsWith("--")) i++; }
  else pos.push(argv[i]);
}
const cmd = pos[0];

async function req(path, method = "GET", body = null) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["X-API-Key"] = apiKey;
  const r = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) { console.error(`HTTP ${r.status}: ${j.error || JSON.stringify(j)}`); process.exit(1); }
  return j;
}

if (cmd === "status") {
  const d = await req("/api/status");
  if (asJson) console.log(JSON.stringify(d, null, 2));
  else console.log(`payer=${d.payer} network=${d.payment_network} auth=${d.auth_required} runs_today=${d.budget?.today?.runs}/${d.budget?.limits?.runsPerDay}`);
} else if (cmd === "cases") {
  const d = await req("/api/play/init");
  if (asJson) console.log(JSON.stringify(d.cases, null, 2));
  else for (const c of d.cases || []) console.log(`${c.attacker.padEnd(14)} -> ${c.defender.padEnd(14)} (${c.trigger.padEnd(13)}) p_v3=${(100 * c.p_v3).toFixed(1)}%`);
} else if (cmd === "oracle") {
  const levers = { J2: opt("--J2", "mid"), J8: opt("--J8", "mid"), J7: opt("--J7", "mid") };
  const d = await req("/api/play/oracle", "POST", { levers });
  if (asJson) console.log(JSON.stringify(d, null, 2));
  else console.log(`p_war=${(100 * d.p_war).toFixed(1)}% (${d.band}) levers=${JSON.stringify(levers)}`);
} else if (cmd === "assess") {
  const [, attacker, defender] = pos;
  if (!attacker || !defender) { console.error("Usage: assess <attacker> <defender> [--topic \"...\"]"); process.exit(1); }
  const topic = opt("--topic", "military tension");
  const draft = await req("/api/assess-simple", "POST", { attacker_name: attacker, defender_name: defender, topic });
  const codes = {
    triggr: opt("--triggr", draft.codes.triggr),
    issue: opt("--issue", draft.codes.issue),
    pc: opt("--pc", draft.codes.pc),
  };
  const out = await req("/api/confirm-simple", "POST", { draft_id: draft.draft_id, codes });
  if (asJson) console.log(JSON.stringify(out, null, 2));
  else {
    const tp = out.telegraph_purchase || {}, c = out.cross_check || {}, s = out.sanctions_check || {};
    console.log(`${out.parties.attacker} -> ${out.parties.defender}: base=${(100 * out.base.p_war).toFixed(1)}%`);
    console.log(`news=${out.news_adjusted?.unavailable ? "unavailable" : `${out.news_adjusted.shift.direction}/${out.news_adjusted.shift.level}`}`);
    console.log(`fact_check=${c.status === "bought" ? c.agreement : c.status} | sanctions=${s.status === "bought" ? s.status_label : s.status}`);
    console.log(`cost=$${out.cost?.telegraph_test_usdc} test USDC | signal=${tp.verify_url || tp.signal_hash || "n/a"}`);
  }
} else {
  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}
