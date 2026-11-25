// Quality gate for purchased news. A paid answer is not automatically usable: the engine can serve a generic LLM fallback and still
// charge (bounties #233), and an answer can be empty, unsourced or about something else. The agent checks what it bought, buys at most
// once more with a narrower query, and reports every attempt (including the money spent on rejected ones).
// The checks are deliberately mechanical and are not validated as a measure of news quality.
import { buyIntent } from "./telegraph.mjs";
import { BudgetError } from "./budget.mjs";

// Extra words that count as naming a state (capital, demonym, short forms). Matched at a word start, case-insensitive.
const ALSO = {
  "china": ["chinese", "beijing", "prc"], "taiwan": ["taipei"], "russia": ["russian", "moscow", "kremlin"], "ukraine": ["ukrainian", "kyiv", "kiev"],
  "united states": ["u.s.", "us ", "american", "washington", "pentagon"], "united kingdom": ["u.k.", "uk ", "british", "britain", "london"],
  "france": ["french", "paris"], "germany": ["german", "berlin"], "india": ["indian", "new delhi"], "pakistan": ["pakistani", "islamabad"],
  "israel": ["israeli", "jerusalem", "tel aviv"], "iran": ["iranian", "tehran"], "north korea": ["pyongyang", "dprk"],
  "south korea": ["seoul"], "japan": ["japanese", "tokyo"], "turkey": ["turkish", "ankara", "turkiye"], "greece": ["greek", "athens"],
  "philippines": ["filipino", "philippine", "manila"], "venezuela": ["venezuelan", "caracas"], "guyana": ["guyanese", "georgetown"],
  "ethiopia": ["ethiopian", "addis"], "eritrea": ["eritrean", "asmara"], "armenia": ["armenian", "yerevan"], "azerbaijan": ["azerbaijani", "azeri", "baku"],
  "serbia": ["serbian", "serb", "belgrade"], "kosovo": ["kosovar", "pristina"], "thailand": ["thai", "bangkok"], "cambodia": ["cambodian", "khmer", "phnom penh"],
};
// Domains whose headlines are removed before the judge model sees the news. Deliberately short: only networks that have been publicly
// documented as coordinated disinformation (the "Pravda"/"Portal Kombat" network, reported by France's VIGINUM in 2024). State media and
// low-quality sites are NOT judged here, so passing this list does not make a source reliable.
export const EXCLUDED_DOMAINS = ["news-pravda.com"];
const isExcluded = host => EXCLUDED_DOMAINS.some(d => host === d || host.endsWith(`.${d}`));
const hostOf = s => String(s).toLowerCase().trim().replace(/^https?:\/\//, "").split(/[\/\s,]/)[0];

/** Removes excluded headlines from `"title" (domain, date); ...` text and the source list. Returns { result, excluded[] }. */
export function stripExcluded(result) {
  const text = String(result?.answer || "");
  const sources = Array.isArray(result?.sources) ? result.sources : null;
  const named = [...text.matchAll(/\(([a-z0-9.-]+\.[a-z]{2,})[,)]/gi)].map(m => m[1].toLowerCase());
  const excluded = [...new Set([...named, ...(sources || []).filter(s => typeof s === "string").map(hostOf)].filter(isExcluded))];
  if (!excluded.length) return { result, excluded };
  const head = text.match(/^[^"]*?:\s*(?=")/)?.[0] ?? "";
  const kept = text.slice(head.length).split(/(?<=\));\s*/).filter(part => {
    const host = part.match(/\(([a-z0-9.-]+\.[a-z]{2,})(?:,[^()]*)?\)\.?\s*$/i)?.[1]?.toLowerCase();
    return !(host && isExcluded(host));
  });
  let answer = kept.length ? head + kept.join("; ").replace(/\.?$/, ".") : "";
  if (excluded.some(h => answer.toLowerCase().includes(h))) answer = ""; // unrecognised layout: drop the whole answer rather than pass it on
  return { result: { ...result, answer, sources: sources && sources.filter(s => !(typeof s === "string" && isExcluded(hostOf(s)))),
    ...(result.brief != null ? { brief: undefined } : {}), result_count: undefined }, excluded };
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function mentions(text, state) {
  const key = String(state).toLowerCase().trim();
  return [key, ...(ALSO[key] || [])].some(w => new RegExp(`(^|[^a-z])${esc(w)}`, "i").test(text));
}

/** purchase = buyIntent() result for NEWS_SEARCH_GENERAL. parties = { attacker, defender }. Returns { accepted, reasons[] }. */
export function checkNews(purchase, parties) {
  if (!purchase?.ok) return { accepted: false, reasons: [`purchase failed: ${purchase?.error || "unknown"}`] };
  const reasons = [];
  const a = purchase.answer || {}, r = purchase.result || {};
  const text = String(r.answer || "").trim();
  if (a.miner_id === "openai" || /fallback/i.test(String(a.delivery || ""))) reasons.push("served by a generic LLM fallback, not a news miner");
  if (!text) reasons.push("empty answer");
  else {
    if (r.result_count != null && Number(r.result_count) === 0) reasons.push("zero results");
    if (!Array.isArray(r.sources) || r.sources.length === 0) reasons.push("no sources listed");
    for (const s of [parties.attacker, parties.defender]) if (s && !mentions(text, s)) reasons.push(`does not mention ${s}`);
  }
  return { accepted: reasons.length === 0, reasons };
}

/**
 * Buy news, check it, and buy once more with the next query if it is rejected. At most two purchases.
 * Returns { purchase, accepted, attempts[] }. A rejected answer is never handed to the judge model.
 */
export async function buyCheckedNews(parties, queries, { budget, buy = buyIntent } = {}) {
  const attempts = [];
  let purchase = null;
  for (const query of [...new Set(queries)].slice(0, 2)) {
    let p;
    try { p = await buy("NEWS_SEARCH_GENERAL", { query }, { budget }); }
    catch (e) {
      if (!(e instanceof BudgetError) || !attempts.length) throw e; // no money for a second try: keep the first verdict
      attempts.push({ query, accepted: false, reasons: [`not bought: ${e.message}`], charged_usdc: 0, signal_hash: null });
      break;
    }
    let excluded = [];
    if (p?.ok && p.result) { const s = stripExcluded(p.result); excluded = s.excluded; p = { ...p, result: s.result }; }
    purchase = p;
    const verdict = checkNews(p, parties);
    const rc = p.receipt || {};
    attempts.push({ query, ...verdict, excluded_domains: excluded, charged_usdc: rc.rail === "escrow" ? (rc.charged_usdc || 0) : (rc.settlement_tx ? 0.01 : 0),
      signal_hash: rc.signal_hash ?? null, verify_url: rc.verify_url ?? null });
    if (verdict.accepted) return { purchase, accepted: true, attempts };
  }
  return { purchase, accepted: false, attempts };
}
