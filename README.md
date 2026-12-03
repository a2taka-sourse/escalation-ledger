# Escalation Ledger

**Telegraph Hackathon Season II · Apps & Agents · Mission 05 Conflict Intelligence**

Given a crisis between two states, Escalation Ledger returns the probability that it ends in full-scale war, and a receipt for every
piece of intelligence it bought to get there.

- **Quick view** (<https://escalation-ledger.onrender.com/#quick>): pick two states or roll a random pair; same checks and confirm step. Switch to Detailed for receipts.
- **Simple mode.** Name two states and one topic line. The agent buys the news on Telegraph, Jev picks the ICB crisis codes from it
  (shown with confidence, editable), and the validated model computes the estimate from the anonymised codes only. The auto-coding was
  tested against ICB coders on 216 crises (pre-registered): above baseline on 11 of 16 fields, but estimates from auto-codes were no better
  than the base rate (`validation/icb/RESULT_autocode.md`). Because the misses concentrate on trigger, issue and setting, simple mode now
  has two steps: it shows the auto-codes and asks you to confirm those three fields before computing the estimate (no second purchase).
  Repeating the same topic reuses the purchase and the Jev answers (0.7 s instead of ~25 s).
- **Validated base estimate (model v3).** The crisis is coded into the same anonymised format as 533 historical crises (ICB v16,
  1918-1989). Jev scores 10 Fearon-style bargaining factors; an ordinal model on the four ICB violence levels combines them with the power
  balance and the two states' past crisis record (as-of; borrowed from horse-racing form lines, with automatic dataset-coding `caveats` footnotes for edge-case dyads such as Ethiopia–Eritrea 1998–2000 vs 2020–22 Tigray war and post-2021 ICB v16 cutoffs). Out-of-time on 216 crises (1990-2021,
  pre-registered): log-lik -81.84 vs base rate -89.25 and power-only -87.88, Brier 0.118, AUC 0.71.
- **What the news changes (not validated).** The agent buys recent news on Telegraph (`NEWS_SEARCH_GENERAL`, x402, test USDC), lets Jev
  re-score with the news attached, and shows how far and why the estimate moved, including a grounded 1-line `because:` sentence extracted from the coverage for each moved factor.
- **The agent checks what it bought.** A paid answer can be a generic LLM fallback, empty, unsourced or off-topic. Such an answer is not
  shown to the judge model; the agent buys once more with a narrower query (still under the budget caps) and the receipt lists every
  attempt, what was discarded and why, and what it cost (`news_check`, `src/newscheck.mjs`). Headlines from the documented "Pravda" disinformation network
  (`news-pravda.com`) are removed before the judge model reads them, and the removal is shown; other sources are not rated.
  The checks are mechanical, not a validated
  measure of news quality.
- **Second source — Touchstone / `livecert` pinned fact check, disagreement left visible.** One verifiable single claim (`extractCheckableClaim`, falling back to the primary headline clause) from the accepted news is bought again as `FACT_CHECK_GENERAL`, pinned to `livecert` via `/engine/v1/ask/livecert` (selected from `touchstone-main.vercel.app/api/pick/FACT_CHECK_GENERAL.json`); the screen
  says whether the fact check supports or disputes it, with its own receipt. Display only: neither estimate changes. One headline only, and
  the miner's cited sources are not verified by the app. A generic-model fallback counts as "no verdict".
- **Third source — Sanctions screening (`SANCTIONS_SCREENING_MATCH_GENERAL`).** Screens a named actor (leader, military unit, state firm) when `sanctions_entity` is supplied; refuses bare country names (`BARE_STATE_NAMES`) before spending to prevent SDN substring/branch false positives (e.g. `"Ethiopia"` matching a charity branch).
- **Receipt.** Telegraph `signal_hash` (verifiable at `/engine/v1/signal/{hash}`), x402 settlement transaction, payer, miner, price, latency,
  and the Jev cost.
- **Priced Audit Dossier export.** One-click Markdown or JSON download bundling the validated base, unvalidated news shift + `because:` lines, disagreement band, and every Telegraph/Jev receipt.
- **External benchmark (context only).** With ISO-3 codes, the app shows the latest open VIEWS forecast (Uppsala University & PRIO)
  for each party: P(>= 25 battle deaths per month) and predicted fatalities. A different quantity, never blended.
- **Recorded violence (context only).** From UCDP: years of interstate armed conflict between the two states (1946-2025, Dyadic 26.1)
  and this year's state-based violence from UCDP's monthly Candidate releases (between the two governments, and on each side's
  territory in the last 3 months). Bundled as a 46 KB snapshot (`scripts/build_ucdp.py` -> `src/model/ucdp_context.json`); not an input
  to the probability.

> Research prototype on the Telegraph **testnet**. Not a forecasting service. Read "How far to trust it" before using any number.

**Live demo: <https://escalation-ledger.onrender.com>** (free hosting: after 15 idle minutes the first request takes up to ~1 minute
to wake the server; an assessment then takes ~20-40 s). Pick a preset and press Assess; the receipt links to the Telegraph signal and the
Base Sepolia settlement. Daily caps apply (100 runs/day).

**Demo video: <https://www.youtube.com/watch?v=dLSEGBQ1xyo>**

**Tutorial video: <https://youtu.be/0L1yqgyY7Mo>**

**Tutorial: <https://dev.to/a2taka-sourse/pay-for-a-telegraph-ask-from-escrow-then-prove-the-charge-in-the-ledger-testnet-nodejs-9i3>**

Hosted run, 2026-11-20 (Russia -> Ukraine, violent trigger): base 30.3 %, news shift up / large, Jev `jev-1.13-free`, signal_hash
`0xeb4d5f80326261a7cbd0221e9a47caf26c18321270969272631185985c256676`, settlement tx
`0x4479bb0061ef05590f18ccab859517e2463d2f4ca8ca6985dd391eda9e9f996c`, 21.8 s.

## Quick start (about 10 minutes)

### Prerequisites
- Node.js 20+ (tested on 24.18).
- An **OpenCode Zen** API key (Jev is served at `https://opencode.ai/zen/v1/systemone`; free model `jev-1.13-free`).
- About 0.0005 **Sepolia ETH** for gas, from any Sepolia faucet (default rail: escrow on Ethereum Sepolia; the test USDC is minted by the
  funding script).
- Only for the x402 fallback: test USDC on Base Sepolia from <https://faucet.circle.com> (no ETH needed).

### Install and configure
```bash
npm install
node scripts/new-wallet.mjs          # creates a throwaway TESTNET wallet in .env and prints its address
# send a little Sepolia ETH to that address
node scripts/fund-escrow.mjs 5        # mints test USDC, approves, deposits into the Telegraph escrow (3 testnet transactions)
# a fresh deposit is spendable only after a later epoch root (bounties #232)
export OPENCODE_ZEN_KEY=...          # or keep it in ~/.local/share/opencode/auth.json (opencode CLI login)
```

### Optional: probe the x402 fallback (6 paid calls, 0.06 Base Sepolia test USDC)
```bash
node scripts/discover.mjs            # free: schemas, miner counts, unpaid 402 quotes
node scripts/probe-buy.mjs           # buys 6 intents, writes receipts/day1-*.json
```

### Run the app
```bash
node server.mjs                      # http://localhost:8787  (UI + API)
```
Sample request:
```bash
curl -X POST localhost:8787/api/assess -H "Content-Type: application/json" -d '{
  "attacker_name":"China","defender_name":"Taiwan",
  "triggr":"7","issue":"2","pc":"2","geo":"same_region","power":"attacker_much",
  "attacker":{"regime":"2","age":"1","territ":"3","nuclear":"4","allycap":"4"},
  "defender":{"regime":"1","age":"5","territ":"1","nuclear":"1","allycap":"2","sizedu":"2"}}'
```
Expected: HTTP 200 in ~20-40 s with `base.p_war`, `news_adjusted.shift` (direction + level) and `news_adjusted.moved_by` (or `unavailable` with a reason; the raw
unvalidated number stays in `news_adjusted.raw` for inspection), per-factor `contributions`,
and `telegraph_purchase` containing `signal_hash` and `verify_url` (escrow: epoch and `receipt_hash` per row; x402: `settlement_tx`). Every run is also saved to `receipts/runs/`.
Code lists for the fields: `GET /api/options`. Budget and model info: `GET /api/status`.

Example result (2026-11-20, China -> Taiwan, show of force): base 10.3 %, news shift up / large, signal_hash
`0x929cf99cfe04fa1e4a422843a77bd8bea74e4275a1b046d12e1b8d61ca3df72f`, settlement tx
`0x11ca7886372d1483eb319dcee867bdd561fef14a30acedad9d23a2316da6b586` (Base Sepolia), 21.5 s.

### CLI & MCP server (zero dependencies)
```bash
node bin/escalation-cli.mjs status
node bin/escalation-cli.mjs oracle --J2 high --J8 low
node bin/escalation-cli.mjs assess China Taiwan --topic "live-fire drills"
node bin/mcp-server.mjs              # stdio JSON-RPC 2.0 MCP server (4 tools: get_status, list_prospective_forecasts, probe_escalation_model, assess_crisis)
```
Optional mainnet-readiness auth: set `API_KEYS=key1,key2` to require `X-API-Key` or `Authorization: Bearer <key>` on paid assessment endpoints (`POST /api/assess*`, `POST /api/confirm-simple`).

### Play tab (`/#play`)
Three tutorial-short games powered by the frozen `model_v3.json` and prospective forecasts (`3x3 Flashpoint Sweeper`, `Underwriter's Desk`, `Black-Box Oracle`), with a consent-gated signature pad and 1200x630 PNG certificate generator.

### Tests
```bash
npm test                             # 22 offline checks: spending guard, news-shift labels, OpenAPI contract (also run by CI)
node scripts/test-budget.mjs         # spending guard (offline)
node scripts/test-parity.mjs         # JS text == training text (749/749) and JS model == Python (needs ICB data, see validation/)
```

## Failure behaviour ("Break it")
| Case | What happens |
|---|---|
| Invalid or missing field | HTTP 400 with the field name, before any money is spent |
| Telegraph purchase fails (timeout, miner error) | Base estimate is still returned; `news_adjusted.unavailable` carries the reason |
| x402 settlement hiccup at the facilitator | Retried once automatically (seen on 2026-11-20) |
| Jev free quota exhausted (`FreeUsageLimitError`) | Falls back to paid `jev-1.13` only if the budget allows; otherwise HTTP 429 |
| Daily run / spend caps reached | HTTP 429 with the cap that was hit |
| Two requests already running | HTTP 429 "busy" |
| More than 6 assessments per hour from one client | HTTP 429 `kind: rate` |
| VIEWS unavailable or unknown ISO code | Benchmark card shows "unavailable"; the assessment is unaffected |
| Unknown payment network without an explicit asset | Server refuses to start |

## Costs and limits
| Item | Per assessment | Caps (env) |
|---|---|---|
| Telegraph `NEWS_SEARCH_GENERAL` | 0.01 test USDC (escrow; x402 fallback). Twice if the first answer is rejected. Plus 0.01 for the `FACT_CHECK_GENERAL` cross-check | `TELEGRAPH_DAILY_USD` = 1.00 |
| Jev x6 (3 base + 3 news) | free, or USD 0.0000572 per call on paid `jev-1.13` (~USD 0.00034) | `JEV_PAID_DAILY_USD` = 0.05, `JEV_PAID_TOTAL_USD` = 1.00 |
| Runs | | `RUNS_PER_DAY` = 100, `MAX_CONCURRENT` = 2 |

Real money spent building and validating this (as of 2026-11-20): about USD 0.12 of paid Jev (~2,080 calls). Telegraph spending is test USDC only.

## How far to trust it
- **Validation** (`validation/icb/`): v1, the 下腦 game-theory engine (Fearon bargaining + quantal response) transplanted as-is, **failed**
  the pre-registered test (worse than the base rate). v2, a logistic layer on Jev's 10 items + power balance, **passed narrowly**:
  holdout log-likelihood -87.29 vs base rate -89.25 and power-only -87.88. It does **not** beat power-only on Brier or AUC, and its top
  quartile over-predicts war (0.37 vs 0.20 observed). Within 1918-1989 (leave-one-decade-out) the Jev items help clearly (+18 nats).
  v2.1 (pre-registered) added Venn-ABERS calibration with the open-source `venn-abers` package: **failed** (holdout log-lik -88.41
  vs -87.29), because the v2 layer is already calibrated within 1918-1989; the over-prediction after 1989 is a shift between eras. Not shipped
  (`validation/icb/RESULT_v2.1.md`).
  **v3 (shipped)**, built from ideas in the author's horse-racing ML work (past-performance features and the full finishing order), was
  chosen on training data only and **passed** its pre-registered holdout test: log-lik -81.84, Brier 0.118, AUC 0.71, the first model here to
  beat power-only on all three. Its gain over v2 is not statistically certain (cluster bootstrap 95% CI -2.9 to +13.3) and the holdout had
  been used four times before (`validation/icb/RESULT_v3.md`). In fact none of the gains on this 216-case holdout is certain at 95%, not
  even over the base rate (post-hoc CIs in `data/posthoc_ci_v3.json`). A sixth, pre-registered test scoring all four violence levels
  **failed** its primary rule against the base rate (CI -45.5 to +38.4) but beat power-only clearly (CI +10.9 to +37.8)
  (`validation/icb/RESULT_v3_ordinal.md`). One crisis drives the width: Kosovo 1999, where v3 gave NATO members 88-97% "no violence".
  **Known blind spot: coalition members joining an intervention against a state they have no history with.**
- **Data**: ICB is hand-coded by researchers from mostly English sources; post-1989 cases rest on thinner sources and coverage is uneven
  by region. The model answers "given a crisis, will it reach full-scale war?", not "will a crisis happen?".
- **News adjustment** is not validated: named, recent news is a different input distribution from the anonymised training text, and the
  shift can be large (+44 and +61 pts in two runs). The UI therefore shows only direction and level
  (negligible <3, small 3-10, moderate 10-25, large >=25 pts) and the factors the news moved; it never shows a news-adjusted probability.
- **Power balance** is entered as a 7-level choice mapped to representative ICB power-discrepancy values.

## Prospective forecasts (frozen 2026-11-25)
The holdout has been used six times, so the next fair test is the future. Forecasts for 12 state pairs (v3, v2 and base rate), with the
resolution rule written first, are frozen in `validation/prospective/` (`PREREG_forecasts_20261125.md`, `SHA256SUMS`). Events through
2027-12-31 are scored against UCDP; few pairs are likely to be scored, so this cannot by itself show that one model is better.

## Telegraph integration
- Default rail: **escrow on the Ethereum Sepolia Diamond** (`TELEGRAPH_RAIL=escrow`): deposit once (`node scripts/fund-escrow.mjs`), each ask is
  authorised with an EIP-191 signature, uses `max_budget_usdc` so Telegraph routes to several ranked miners, bills one row per used answer
  in the epoch ledger root, and never bills a failed call. Each row's `receipt_hash` can be proven at `/v1/blocks/{epoch}/deliveries/{hash}`.
  If escrow is unusable (no option, or the node has not yet credited a deposit) the app falls back to x402.
- Ledger check: each escrow receipt row has a "check ledger" button (`GET /api/ledger-check`). It confirms the node's epoch block lists the
  delivery with our payer, intent and amount (first purchases: epoch 26, recorded). The Merkle leaf format is not published, so the proof is
  shown but not re-derived locally.
- Fallback rail: x402 `exact` on Base Sepolia (`eip155:84532`), Circle test USDC, per-call spend control 0.01 USDC.
- Every purchase is inspectable: `GET https://devnode.telegraphprotocol.com/engine/v1/signal/{signal_hash}` returns the signal, the payload
  it was hashed over and the paying wallet.
- Network findings from building this (see `DAY1.md`): failed Base Sepolia requests are still charged; LLM-fallback answers are billed
  while `cost_usd` reports 0; `FACT_CHECK` returned an empty verdict; no Intent offers live prediction-market odds
  (`docs/ISSUE_DRAFT_prediction_market_odds.md`).

## Repository map
`server.mjs` HTTP server · `public/index.html` UI · `src/pipeline.mjs` assessment · `src/codes.mjs` coded-text builder ·
`src/jev.mjs` Jev client + paid fallback · `src/model.mjs` frozen v3 model (`src/model/model_v3.json`, v2 kept for reference) · `src/rivalry.mjs` ICB crisis record · `src/telegraph.mjs` x402 purchases ·
`src/budget.mjs` caps · `src/game.mjs` port of the 下腦 game (kept for reference; failed on real crises) · `validation/` all pre-registrations,
scripts and results.

## Data credit
International Crisis Behavior Project, v16 (Brecher, Wilkenfeld et al.), <https://sites.duke.edu/icbdata/>. Raw ICB files are not
redistributed here; download them into `data/icb_raw/` to rerun the validation.

Uppsala Conflict Data Program (UCDP), <https://ucdp.uu.se>, CC BY 4.0: UCDP Dyadic Dataset v26.1 (Harbom, Melander & Wallensteen 2008;
Davies et al. 2025) and UCDP Candidate Events Dataset, monthly releases 2026-01..2026-10 (Hegre et al. 2020). The bundled snapshot is an
aggregate derived from these files; the Candidate data are preliminary. Rebuild: download the CSVs into `data/ucdp_raw/` and run
`py -I scripts/build_ucdp.py data/ucdp_raw/Dyadic_v26_1.csv src/model/ucdp_context.json data/ucdp_raw/GEDEvent_v26_01_26_09.csv data/ucdp_raw/GEDEvent_v26_0_10.csv`.
