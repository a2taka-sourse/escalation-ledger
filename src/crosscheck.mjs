// Second source: one headline from the accepted news is bought a second time as a FACT_CHECK, so that agreement or disagreement between
// two paid inputs is visible. Display only: it never changes either estimate, and the miner's verdict is not verified by this app.
import { buyIntent } from "./telegraph.mjs";

const INTENT = "FACT_CHECK_GENERAL";

/** First `"title" (domain, date)` in the news answer, or null. */
export function firstHeadline(text) {
  const m = String(text || "").match(/"([^"]{12,300})"\s*\(([a-z0-9.-]+\.[a-z]{2,})[,)]/i);
  return m ? { claim: m[1].replace(/\s*\(\d{4}\)\s*$/, "").trim(), domain: m[2].toLowerCase() } : null;
}

export function readVerdict(purchase) {
  const a = purchase?.answer || {}, r = purchase?.result || {};
  if (/^openai$/i.test(String(a.miner_id || "")) || /general model/i.test(String(a.miner_name || ""))) return "no verdict";
  const v = String(r.verdict ?? "").trim().toLowerCase();
  if (v === "true" || v === "supported") return "supports";
  if (v === "false" || v === "refuted") return "disputes";
  if (/mixed|partly|partially|misleading/.test(v)) return "partly disputes";
  return "no verdict";
}

/** Never throws: a failed or unaffordable second source leaves the assessment unchanged. */
export async function crossCheck(newsText, { budget, buy = buyIntent } = {}) {
  const h = firstHeadline(newsText);
  if (!h) return { status: "not run", reason: "no headline found in the news answer", charged_usdc: 0 };
  const slug = process.env.FACT_CHECK_SLUG || "livecert";
  let p;
  try { p = await buy(INTENT, { claim: h.claim }, { budget, timeoutMs: 30000, slug }); }
  catch (e) { return { status: "not run", reason: String(e.message).slice(0, 200), claim: h.claim, headline_from: h.domain, pinned_slug: slug, charged_usdc: 0 }; }
  const rc = p.receipt || {}, r = p.result || {};
  const charged = rc.rail === "escrow" ? (rc.charged_usdc || 0) : (rc.settlement_tx ? 0.01 : 0);
  if (!p.ok) return { status: "failed", reason: String(p.error).slice(0, 200), claim: h.claim, headline_from: h.domain, pinned_slug: slug, charged_usdc: charged, receipt: rc };
  return {
    status: "bought", agreement: readVerdict(p), claim: h.claim, headline_from: h.domain,
    pinned_slug: rc.pinned_slug ?? slug,
    pick_source: "touchstone-main.vercel.app/api/pick/FACT_CHECK_GENERAL.json",
    miner_verdict: r.verdict ?? null, miner_reasoning: r.reasoning ? String(r.reasoning).slice(0, 600) : null,
    miner_sources: Array.isArray(r.sources) ? r.sources.slice(0, 8).map(s => String(s).slice(0, 200)) : [],
    miner: p.answer?.miner_name ?? p.answer?.miner_id ?? null, charged_usdc: charged, receipt: rc, used_in_estimate: false,
  };
}

const SANCTIONS_INTENT = "SANCTIONS_SCREENING_MATCH_GENERAL";

/** Third paid source: screens the acting state/entity on Telegraph. Display only; never throws or alters estimates. */
export async function sanctionsCheck(name, { budget, buy = buyIntent } = {}) {
  const target = String(name || "").trim();
  if (!target) return { status: "not run", reason: "no entity name", charged_usdc: 0 };
  let p;
  try { p = await buy(SANCTIONS_INTENT, { name: target }, { budget, timeoutMs: 30000 }); }
  catch (e) { return { status: "not run", reason: String(e.message).slice(0, 200), name: target, charged_usdc: 0 }; }
  const rc = p.receipt || {}, r = p.result || {}, a = p.answer || {};
  const charged = rc.rail === "escrow" ? (rc.charged_usdc || 0) : (rc.settlement_tx ? 0.01 : 0);
  if (!p.ok) return { status: "failed", reason: String(p.error).slice(0, 200), name: target, charged_usdc: charged, receipt: rc };
  const isFallback = /^openai$/i.test(String(a.miner_id || "")) || /general model/i.test(String(a.miner_name || ""));
  const matched = isFallback ? null : (typeof r.matched === "boolean" ? r.matched : null);
  return {
    status: "bought",
    name: target,
    matched,
    status_label: matched === true ? "match" : matched === false ? "clear" : "no verdict",
    matches: Array.isArray(r.matches) ? r.matches.slice(0, 6).map(s => String(s).slice(0, 120)) : [],
    lists: Array.isArray(r.lists) ? r.lists.slice(0, 6).map(s => String(s).slice(0, 80)) : [],
    match_score: typeof r.match_score === "number" ? Number(r.match_score.toFixed(3)) : null,
    miner: a.miner_name ?? a.miner_id ?? null,
    charged_usdc: charged,
    receipt: rc,
    used_in_estimate: false,
  };
}
