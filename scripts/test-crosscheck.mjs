// Offline checks for the second-source cross-check. No network: the purchase function is a stub.
import { firstHeadline, readVerdict, crossCheck, sanctionsCheck } from "../src/crosscheck.mjs";
let fail = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fail++; };
const text = 'Recent coverage includes: "China Is Rehearsing A Blockade Of Taiwan (2026)" (example.com, 17 November 2026).';
const bought = verdict => async (_intent, _params, opts) => ({ ok: true, answer: { miner_name: "TxLens" }, result: { verdict }, receipt: { rail: "escrow", charged_usdc: 0.01, pinned_slug: opts?.slug ?? null } });

ok(firstHeadline(text)?.claim === "China Is Rehearsing A Blockade Of Taiwan" && firstHeadline(text).domain === "example.com", "headline and domain extracted");
ok(firstHeadline("no quoted title here") === null, "no headline, no claim");
ok(readVerdict({ result: { verdict: "True" } }) === "supports" && readVerdict({ result: { verdict: "False" } }) === "disputes", "true/false mapped");
ok(readVerdict({ result: { verdict: "Unverified" } }) === "no verdict", "unverified is not agreement");
ok(readVerdict({ answer: { miner_name: "Telegraph general model" }, result: { verdict: "True" } }) === "no verdict", "LLM fallback verdict is ignored");
let r = await crossCheck(text, { buy: bought("False") });
ok(r.agreement === "disputes" && r.charged_usdc === 0.01 && r.used_in_estimate === false && r.pinned_slug === "livecert", "disagreement kept, pinned to livecert, charge reported, estimate untouched");
r = await crossCheck(text, { buy: async () => { throw new Error("daily Telegraph budget reached"); } });
ok(r.status === "not run" && r.charged_usdc === 0, "budget refusal does not break the assessment");
r = await crossCheck(text, { buy: async () => ({ ok: false, error: "timeout", receipt: { rail: "escrow", charged_usdc: 0 } }) });
ok(r.status === "failed" && r.charged_usdc === 0, "failed purchase is reported");

let s = await sanctionsCheck("Ethiopia", { buy: async () => { throw new Error("should not buy"); } });
ok(s.status === "not run" && s.charged_usdc === 0, "bare state name refused before spending");
s = await sanctionsCheck("Garantex Europe", {
  buy: async () => ({ ok: true, answer: { miner_name: "ChainSight" }, result: { matched: true, matches: ["GARANTEX EUROPE OU"], lists: ["OFAC SDN"], match_score: 0.892 }, receipt: { rail: "escrow", charged_usdc: 0.01 } }),
});
ok(s.status === "bought" && s.matched === true && s.status_label === "match" && s.charged_usdc === 0.01 && s.used_in_estimate === false, "sanctions match recorded without altering estimate");
s = await sanctionsCheck("Garantex Europe", {
  buy: async () => ({ ok: true, answer: { miner_name: "Telegraph general model" }, result: { matched: true }, receipt: { rail: "escrow", charged_usdc: 0.01 } }),
});
ok(s.matched === null && s.status_label === "no verdict", "sanctions LLM fallback ignored");
s = await sanctionsCheck("Garantex Europe", { buy: async () => { throw new Error("daily Telegraph budget reached"); } });
ok(s.status === "not run" && s.charged_usdc === 0, "sanctions budget refusal does not break assessment");
s = await sanctionsCheck("Garantex Europe", { buy: async () => ({ ok: false, error: "timeout", receipt: { rail: "escrow", charged_usdc: 0 } }) });
ok(s.status === "failed" && s.charged_usdc === 0, "sanctions failed purchase reported");

const { extractCheckableClaim } = await import("../src/crosscheck.mjs");
const ec = extractCheckableClaim('"Analysis: Horn of Africa tensions rise | Live updates" (reuters.com, 2026). Eritrea mobilised troops on the border this week.');
ok(ec && ec.claim === "Eritrea mobilised troops on the border this week." && ec.claim_source === "extracted_claim", "extractCheckableClaim pulls verifiable claim");

console.log(fail ? `${fail} failed` : "all ok");
if (fail) process.exitCode = 1;
