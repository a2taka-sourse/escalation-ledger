// Offline checks for the second-source cross-check. No network: the purchase function is a stub.
import { firstHeadline, readVerdict, crossCheck } from "../src/crosscheck.mjs";
let fail = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fail++; };
const text = 'Recent coverage includes: "China Is Rehearsing A Blockade Of Taiwan (2026)" (example.com, 17 November 2026).';
const bought = verdict => async () => ({ ok: true, answer: { miner_name: "TxLens" }, result: { verdict }, receipt: { rail: "escrow", charged_usdc: 0.01 } });

ok(firstHeadline(text)?.claim === "China Is Rehearsing A Blockade Of Taiwan" && firstHeadline(text).domain === "example.com", "headline and domain extracted");
ok(firstHeadline("no quoted title here") === null, "no headline, no claim");
ok(readVerdict({ result: { verdict: "True" } }) === "supports" && readVerdict({ result: { verdict: "False" } }) === "disputes", "true/false mapped");
ok(readVerdict({ result: { verdict: "Unverified" } }) === "no verdict", "unverified is not agreement");
ok(readVerdict({ answer: { miner_name: "Telegraph general model" }, result: { verdict: "True" } }) === "no verdict", "LLM fallback verdict is ignored");
let r = await crossCheck(text, { buy: bought("False") });
ok(r.agreement === "disputes" && r.charged_usdc === 0.01 && r.used_in_estimate === false, "disagreement kept, charge reported, estimate untouched");
r = await crossCheck(text, { buy: async () => { throw new Error("daily Telegraph budget reached"); } });
ok(r.status === "not run" && r.charged_usdc === 0, "budget refusal does not break the assessment");
r = await crossCheck(text, { buy: async () => ({ ok: false, error: "timeout", receipt: { rail: "escrow", charged_usdc: 0 } }) });
ok(r.status === "failed" && r.charged_usdc === 0, "failed purchase is reported");
console.log(fail ? `${fail} failed` : "all ok");
if (fail) process.exitCode = 1;
