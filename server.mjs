// Minimal HTTP server: static UI + JSON API. `node server.mjs` (PORT, default 8787).
// Every response carries an X-Request-Id; every request writes one JSON log line (no secrets, no request body).
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { assess, assessSimple, confirmSimple, InputError, BudgetError, UpstreamError, VALIDATION } from "./src/pipeline.mjs";
import { checkDelivery } from "./src/ledger.mjs";
import { Budget } from "./src/budget.mjs";
import { MODEL_V3_INFO } from "./src/model.mjs";
import * as C from "./src/codes.mjs";
import { payerAddress, NETWORK } from "./src/telegraph.mjs";
import { loadCases, probeOracle, ORACLE_CHALLENGES, PlayLedger, PlayInputError } from "./src/play.mjs";

const budget = new Budget();
const playLedger = new PlayLedger();
const PLAY_CASES = loadCases();
const PORT = Number(process.env.PORT || 8787);
let busy = 0;
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT || 2);

// Optional API key gate (Mainnet readiness). When API_KEYS is unset, public demo remains open.
const API_KEYS = new Set(String(process.env.API_KEYS || "").split(",").map(s => s.trim()).filter(Boolean));
function authOk(req) {
  if (API_KEYS.size === 0) return true;
  const raw = String(req.headers["x-api-key"] || req.headers.authorization?.replace(/^Bearer\s+/i, "") || "").trim();
  if (!raw) return false;
  const a = Buffer.from(raw);
  for (const k of API_KEYS) {
    const b = Buffer.from(k);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}

// Per-client sliding-window rate limit for paid assessments (in memory; resets on restart).
// Known limit: keyed on the first X-Forwarded-For entry, which a client can set; daily spending caps remain the real backstop.
const RATE_PER_HOUR = Number(process.env.RATE_PER_CLIENT_PER_HOUR || 6);
const hits = new Map();
function clientId(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
}
function rateOk(req) {
  const id = clientId(req), now = Date.now(), win = 3600_000;
  const recent = (hits.get(id) || []).filter(t => now - t < win);
  if (recent.length >= RATE_PER_HOUR) { hits.set(id, recent); return false; }
  recent.push(now); hits.set(id, recent);
  if (hits.size > 10000) hits.clear(); // bound memory
  return true;
}

function log(entry) { console.log(JSON.stringify({ ts: new Date().toISOString(), ...entry })); }

async function body(req, limit = 20000) {
  let s = "";
  for await (const ch of req) { s += ch; if (s.length > limit) throw new InputError("body too large"); }
  try { return JSON.parse(s || "{}"); } catch { throw new InputError("invalid JSON"); }
}

createServer(async (req, res) => {
  const id = randomUUID(), t0 = Date.now(), url = new URL(req.url, "http://x");
  const meta = {};
  const send = (code, obj, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Request-Id": id });
    res.end(type === "application/json" ? JSON.stringify(obj, null, 1) : obj);
    log({ id, method: req.method, path: url.pathname, status: code, ms: Date.now() - t0, ...meta });
  };
  try {
    if (req.method === "GET" && url.pathname === "/") return send(200, readFileSync("public/index.html", "utf8"), "text/html; charset=utf-8");
    if (req.method === "GET" && url.pathname === "/play.js") return send(200, readFileSync("public/play.js", "utf8"), "application/javascript; charset=utf-8");
    const pairImg = url.pathname.match(/^\/pairs\/(china-taiwan|russia-ukraine|israel-iran|india-pakistan|ethiopia-eritrea|north-korea-south-korea)\.webp$/);
    if (req.method === "GET" && pairImg) { res.writeHead(200, { "Content-Type": "image/webp", "Cache-Control": "public, max-age=86400" }); return res.end(readFileSync(`public/pairs/${pairImg[1]}.webp`)); }
    if (req.method === "GET" && url.pathname === "/api/play/init")
      return send(200, { cases: PLAY_CASES, challenges: ORACLE_CHALLENGES, ledger: await playLedger.status() });
    if (req.method === "POST" && url.pathname === "/api/play/event") {
      const b = await body(req);
      const r = await playLedger.recordEvent(b);
      meta.play_game = b.game; meta.play_event = b.event || "play";
      return send(200, { ok: true, ...r });
    }
    if (req.method === "POST" && url.pathname === "/api/play/oracle") {
      const b = await body(req);
      const out = probeOracle(b.levers);
      await playLedger.recordEvent({ game: "oracle" });
      meta.play_game = "oracle";
      return send(200, { ...out, probe_id: id });
    }
    if (req.method === "POST" && url.pathname === "/api/play/sign") {
      const record = await playLedger.sign(await body(req));
      meta.play_signed = record.record_hash;
      return send(200, { ok: true, record, ledger: await playLedger.status() });
    }
    if (req.method === "GET" && url.pathname === "/api/options") {
      const { TRIGGR, ISSUE, PC, REGIME, AGE, TERRIT, NUCLEAR, ALLY, SIZEDU, POWER, GEO } = C;
      return send(200, { TRIGGR, ISSUE, PC, REGIME, AGE, TERRIT, NUCLEAR, ALLY, SIZEDU, POWER: Object.keys(POWER), GEO: Object.keys(GEO) });
    }
    if (req.method === "GET" && url.pathname === "/api/status")
      return send(200, { budget: await budget.status(), model: MODEL_V3_INFO, validation: VALIDATION, payer: payerAddress(), payment_network: NETWORK, auth_required: API_KEYS.size > 0 });
    if (req.method === "GET" && url.pathname === "/api/ledger-check") {
      const q = url.searchParams;
      const r = await checkDelivery(q.get("epoch"), q.get("hash"), { payer: payerAddress(), intent: q.get("intent") || undefined,
        usdc: q.get("usdc") != null ? Number(q.get("usdc")) : undefined });
      meta.ledger = r.status;
      return send(200, r);
    }
    if (req.method === "POST" && url.pathname === "/api/confirm-simple") {
      if (!authOk(req)) { meta.kind = "auth"; return send(401, { error: "API key required", kind: "auth", request_id: id }); }
      // the draft's news is reused and its fact check is bought at most once per draft, so this does not consume the per-client rate limit
      if (busy >= MAX_CONCURRENT) { meta.kind = "busy"; return send(429, { error: "busy, try again in a minute", kind: "busy", request_id: id }); }
      busy++;
      try {
        const out = await confirmSimple(await body(req), { budget, requestId: id });
        Object.assign(meta, { mode: "simple-confirm", confirmed: out.auto_coding.confirmed_by_user.join(","), changed: out.auto_coding.changed_by_user.join(","),
          jev_cached: out.base?.jev_cached, news: out.news_adjusted?.shift ? `${out.news_adjusted.shift.direction}/${out.news_adjusted.shift.level}` : "unavailable" });
        return send(200, out);
      } finally { busy--; }
    }
    if (req.method === "POST" && (url.pathname === "/api/assess" || url.pathname === "/api/assess-simple")) {
      if (!authOk(req)) { meta.kind = "auth"; return send(401, { error: "API key required", kind: "auth", request_id: id }); }
      if (!rateOk(req)) { meta.kind = "rate"; return send(429, { error: `rate limit: ${RATE_PER_HOUR} assessments per hour per client`, kind: "rate", request_id: id }); }
      if (busy >= MAX_CONCURRENT) { meta.kind = "busy"; return send(429, { error: "busy, try again in a minute", kind: "busy", request_id: id }); }
      busy++;
      try {
        const run = url.pathname === "/api/assess-simple" ? assessSimple : assess;
        const out = await run(await body(req), { budget, requestId: id });
        meta.mode = out.mode || "full"; meta.rail = out.telegraph_purchase?.rail; meta.news_reused = out.telegraph_purchase?.reused_from_cache;
        Object.assign(meta, { signal_hash: out.telegraph_purchase?.signal_hash, settlement_tx: out.telegraph_purchase?.settlement_tx,
          jev_cached: out.base?.jev_cached, news: out.news_adjusted?.shift ? `${out.news_adjusted.shift.direction}/${out.news_adjusted.shift.level}` : "unavailable" });
        return send(200, out);
      } finally { busy--; }
    }
    return send(404, { error: "not found", request_id: id });
  } catch (e) {
    if (e instanceof InputError || e instanceof PlayInputError) { meta.kind = "input"; return send(400, { error: e.message, request_id: id }); }
    if (e instanceof BudgetError) { meta.kind = e.kind; return send(429, { error: e.message, kind: e.kind, request_id: id }); }
    if (e instanceof UpstreamError) { meta.kind = "upstream"; return send(502, { error: e.message, request_id: id }); }
    meta.kind = "upstream"; meta.detail = String(e.message).slice(0, 200);
    return send(502, { error: "upstream failure", detail: String(e.message).slice(0, 300), request_id: id });
  }
}).listen(PORT, () => log({ msg: `escalation app on http://localhost:${PORT}`, payment_network: NETWORK }));
