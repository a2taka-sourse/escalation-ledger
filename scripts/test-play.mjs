// Offline tests for src/play.mjs: cases, Oracle physics, and PlayLedger signing/persistence.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { loadCases, probeOracle, ORACLE_CHALLENGES, PlayLedger, PlayInputError } from "../src/play.mjs";

const cases = loadCases();
assert.equal(cases.length, 24, "expected 24 prospective forecast rows");
assert.ok(cases.filter(c => c.p_v3 >= 0.44).length >= 2, "need >=2 high-risk mines for 3x3 sweeper");
assert.ok(cases.filter(c => c.p_v3 <= 0.28).length >= 7, "need >=7 low-risk safe tiles for 3x3 sweeper");

const base = probeOracle({ J2: "mid", J8: "mid", J7: "mid" });
const j2High = probeOracle({ J2: "high", J8: "mid", J7: "mid" });
const j8High = probeOracle({ J2: "mid", J8: "high", J7: "mid" });
assert.ok(j2High.p_war > base.p_war, `J2 high (${j2High.p_war}) should be > base (${base.p_war})`);
assert.ok(j8High.p_war < base.p_war, `J8 high (${j8High.p_war}) should be < base (${base.p_war})`);
assert.equal(ORACLE_CHALLENGES.length, 3);

const tmpLedger = join(tmpdir(), `play-ledger-test-${Date.now()}.json`);
try {
  const ledger = new PlayLedger({
    get: async () => {
      const { existsSync, readFileSync } = await import("node:fs");
      return existsSync(tmpLedger) ? JSON.parse(readFileSync(tmpLedger, "utf8")) : { total_plays: 0, signed_count: 0, signed_runs: [] };
    },
    set: async v => {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(tmpLedger, JSON.stringify(v));
    },
  });

  const ev = await ledger.recordEvent({ game: "sweeper" });
  assert.equal(ev.total_plays, 1);

  await assert.rejects(() => ledger.sign({ handle: "alice", agreed: false, game: "sweeper", score_label: "7/7" }), PlayInputError);
  await assert.rejects(() => ledger.sign({ handle: "", agreed: true, game: "sweeper", score_label: "7/7" }), PlayInputError);

  const rec = await ledger.sign({ handle: "alice", agreed: true, game: "sweeper", score_label: "Cleared 7/7", summary: "test" });
  assert.ok(rec.record_hash.startsWith("0x") && rec.record_hash.length === 66);

  const st = await ledger.status();
  assert.equal(st.total_plays, 1);
  assert.equal(st.signed_count, 1);
  assert.equal(st.recent_signed[0].handle, "alice");
  console.log("ok   test-play (cases, oracle physics, ledger sign/validation)");
} finally {
  rmSync(tmpLedger, { force: true });
}
