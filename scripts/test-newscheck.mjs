// Offline checks for the news quality gate. No network: the purchase function is a stub.
import { checkNews, buyCheckedNews, mentions, stripExcluded } from "../src/newscheck.mjs";
import { BudgetError } from "../src/budget.mjs";
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) fail++; };
const parties = { attacker: "China", defender: "Taiwan" };
const good = { ok: true, answer: { miner_id: "302", delivery: "specialist" }, receipt: { rail: "escrow", charged_usdc: 0.01, signal_hash: "0xa" },
  result: { answer: "Chinese aircraft near Taiwan (example.com)", result_count: 1, sources: ["example.com"] } };
const withResult = r => ({ ...good, result: { ...good.result, ...r } });

ok(checkNews(good, parties).accepted, "sourced answer naming both states is accepted (demonym counts)");
ok(!checkNews({ ...good, answer: { miner_id: "openai" } }, parties).accepted, "generic LLM fallback is rejected");
ok(checkNews(withResult({ answer: "" }), parties).reasons.includes("empty answer"), "empty answer is rejected");
ok(!checkNews(withResult({ sources: [] }), parties).accepted, "unsourced answer is rejected");
ok(checkNews(withResult({ answer: "Rocket launch from Florida" }), parties).reasons.length === 2, "off-topic answer names both missing states");
ok(!mentions("a business forum", "United States"), "'us ' inside a word does not count");

const stub = list => { let i = 0; return async () => { const x = list[i++]; if (x instanceof Error) throw x; return x; }; };
let r = await buyCheckedNews(parties, ["q1", "q2"], { buy: stub([withResult({ sources: [] }), good]) });
ok(r.accepted && r.attempts.length === 2 && r.attempts[0].charged_usdc === 0.01, "rejected once, bought again, both charges reported");
r = await buyCheckedNews(parties, ["q1", "q2"], { buy: stub([good]) });
ok(r.accepted && r.attempts.length === 1, "no second purchase when the first passes");
r = await buyCheckedNews(parties, ["q1", "q1"], { buy: stub([withResult({ sources: [] })]) });
ok(!r.accepted && r.attempts.length === 1, "identical query is not bought twice");
r = await buyCheckedNews(parties, ["q1", "q2"], { buy: stub([withResult({ sources: [] }), new BudgetError("telegraphDaily", "daily Telegraph budget reached")]) });
ok(!r.accepted && r.attempts[1].charged_usdc === 0, "budget stops the second purchase without losing the first verdict");
const mixed = { answer: 'Recent coverage includes: "China drills near Taiwan" (example.com, 1 November 2026); "Taiwan gives up" (switzerland.news-pravda.com, 2 November 2026).',
  result_count: 2, sources: ["example.com", "switzerland.news-pravda.com"] };
let s = stripExcluded(mixed);
ok(s.excluded.length === 1 && !s.result.answer.includes("gives up") && s.result.answer.includes("drills") && s.result.sources.length === 1, "excluded headline and source removed, the rest kept");
ok(stripExcluded({ answer: '"x" (notnews-pravda.com)', sources: ["notnews-pravda.com"] }).excluded.length === 0, "look-alike domain is not matched");
r = await buyCheckedNews(parties, ["q1"], { buy: stub([withResult({ answer: 'News: "China and Taiwan" (news-pravda.com, today).', sources: ["news-pravda.com"] })]) });
ok(!r.accepted && r.purchase.result.answer === "" && r.attempts[0].excluded_domains[0] === "news-pravda.com", "nothing left after exclusion -> rejected");
console.log(fail ? `${fail} failed` : "all ok");
if (fail) process.exitCode = 1;
