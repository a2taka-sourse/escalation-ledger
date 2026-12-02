// Second source: one headline from the accepted news is bought a second time as a FACT_CHECK, so that agreement or disagreement between
// two paid inputs is visible. Display only: it never changes either estimate, and the miner's verdict is not verified by this app.
import { buyIntent } from "./telegraph.mjs";

const INTENT = "FACT_CHECK_GENERAL";

/** First `"title" (domain, date)` in the news answer, or null. Strips noisy prefixes like Breaking:/Analysis:. */
export function firstHeadline(text) {
  const m = String(text || "").match(/"([^"]{12,300})"\s*\(([a-z0-9.-]+\.[a-z]{2,})[,)]/i);
  if (!m) return null;
  const claim = m[1].replace(/^(?:breaking|analysis|opinion|watch|live)\s*:\s*/i, "").replace(/\s*\(\d{4}\)\s*$/, "").trim();
  return { claim, domain: m[2].toLowerCase() };
}

const CHECKABLE_VERB = /\b(mobilised|mobilized|deployed|struck|fired|signed|seized|closed|accused|announced|sanctioned|crossed|launched|agreed|rejected|ordered|withdrew|blocked|clashed|killed|arrested|bombed|shelled|invaded|occupied|moved troops|sent troops|conducted|warned)\b/i;

/** Pull one concrete verifiable claim (6-30 words) from the news answer, falling back to the primary headline clause. */
export function extractCheckableClaim(text) {
  const h = firstHeadline(text);
  const raw = String(text || "").replace(/\([a-z0-9.-]+\.[a-z]{2,}[^)]*\)/gi, "").replace(/^\s*[-*•]\s+/gm, "");
  const sentences = raw.split(/(?<=[.!?])\s+|\n+/).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  for (const s of sentences) {
    if (s.endsWith("?") || /^(?:opinion|analysis|why)\s*[: ]/i.test(s)) continue;
    const primary = s.split(/\s+(?:\||—|;)\s+/)[0].replace(/^["“]|["”]$/g, "").trim();
    const words = primary.split(/\s+/).length;
    if (words >= 6 && words <= 30 && CHECKABLE_VERB.test(primary)) {
      return { claim: primary, domain: h?.domain ?? null, claim_source: "extracted_claim" };
    }
  }
  if (!h) return null;
  const primaryHeadline = h.claim.split(/\s+(?:\||—|–)\s+/)[0].trim();
  return { claim: primaryHeadline || h.claim, domain: h.domain, claim_source: "headline" };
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
  const h = extractCheckableClaim(newsText);
  if (!h) return { status: "not run", reason: "no headline found in the news answer", charged_usdc: 0 };
  const slug = process.env.FACT_CHECK_SLUG || "livecert";
  let p;
  try { p = await buy(INTENT, { claim: h.claim }, { budget, timeoutMs: 30000, slug }); }
  catch (e) { return { status: "not run", reason: String(e.message).slice(0, 200), claim: h.claim, claim_source: h.claim_source, headline_from: h.domain, pinned_slug: slug, charged_usdc: 0 }; }
  const rc = p.receipt || {}, r = p.result || {};
  const charged = rc.rail === "escrow" ? (rc.charged_usdc || 0) : (rc.settlement_tx ? 0.01 : 0);
  if (!p.ok) return { status: "failed", reason: String(p.error).slice(0, 200), claim: h.claim, claim_source: h.claim_source, headline_from: h.domain, pinned_slug: slug, charged_usdc: charged, receipt: rc };
  return {
    status: "bought", agreement: readVerdict(p), claim: h.claim, claim_source: h.claim_source, headline_from: h.domain,
    pinned_slug: rc.pinned_slug ?? slug,
    pick_source: "touchstone-main.vercel.app/api/pick/FACT_CHECK_GENERAL.json",
    miner_verdict: r.verdict ?? null, miner_reasoning: r.reasoning ? String(r.reasoning).slice(0, 600) : null,
    miner_sources: Array.isArray(r.sources) ? r.sources.slice(0, 8).map(s => String(s).slice(0, 200)) : [],
    miner: p.answer?.miner_name ?? p.answer?.miner_id ?? null, charged_usdc: charged, receipt: rc, used_in_estimate: false,
  };
}

const SANCTIONS_INTENT = "SANCTIONS_SCREENING_MATCH_GENERAL";
const BARE_STATE_NAMES = new Set([
  "china", "taiwan", "india", "pakistan", "north korea", "south korea", "japan", "philippines",
  "israel", "iran", "russia", "ukraine", "estonia", "turkey", "greece", "venezuela", "guyana",
  "ethiopia", "eritrea", "azerbaijan", "armenia", "serbia", "kosovo", "thailand", "cambodia",
  "united states", "united kingdom", "france", "germany", "syria", "iraq", "yemen", "sudan",
]);

/** Third paid source: screens a named actor (leader, unit, state firm) on Telegraph. Refuses bare state names to avoid SDN branch false positives. */
export async function sanctionsCheck(name, { budget, buy = buyIntent } = {}) {
  const target = String(name || "").trim();
  if (!target) return { status: "not run", reason: "no named actor supplied (state-vs-state runs skip bare country names)", charged_usdc: 0 };
  if (BARE_STATE_NAMES.has(target.toLowerCase())) {
    return { status: "not run", reason: "bare state names are not SDN entries (avoids branch/substring false positives); supply a named actor", name: target, charged_usdc: 0 };
  }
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
