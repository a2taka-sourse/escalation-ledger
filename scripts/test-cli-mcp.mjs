// Offline CI test for optional API_KEYS auth, bin/escalation-cli.mjs, and bin/mcp-server.mjs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";

const PORT = 8798;
const BASE = `http://localhost:${PORT}`;
const tmpLedger = join(tmpdir(), `play-cli-test-${Date.now()}.json`);
const env = {
  ...process.env,
  PORT: String(PORT),
  PLAY_LEDGER_FILE: tmpLedger,
  API_KEYS: "test-secret-key",
  EVM_PRIVATE_KEY: "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
};

const srv = spawn(process.execPath, ["server.mjs"], { env, stdio: ["ignore", "pipe", "pipe"] });
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error("server start timeout")), 8000);
  srv.stdout.on("data", d => { if (String(d).includes("escalation app")) { clearTimeout(t); resolve(); } });
  srv.on("exit", c => { clearTimeout(t); reject(new Error(`server exited ${c}`)); });
});

try {
  // 1. Auth check
  const st = await (await fetch(`${BASE}/api/status`)).json();
  assert.equal(st.auth_required, true);

  const r401 = await fetch(`${BASE}/api/assess`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(r401.status, 401);

  const r400 = await fetch(`${BASE}/api/assess`, { method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": "test-secret-key" }, body: "{}" });
  assert.equal(r400.status, 400);
  console.log("ok   API_KEYS auth gate (401 without key, 400 with key)");

  // 2. CLI status & oracle
  const runCli = args => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ["bin/escalation-cli.mjs", ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", d => { out += d; });
    p.stderr.on("data", d => { err += d; });
    p.on("close", c => c === 0 ? resolve(JSON.parse(out)) : reject(new Error(`cli ${c}: ${err}`)));
  });

  const cliSt = await runCli(["status", "--url", BASE, "--json"]);
  assert.equal(cliSt.auth_required, true);
  const cliOr = await runCli(["oracle", "--J2", "high", "--J8", "low", "--url", BASE, "--json"]);
  assert.ok(cliOr.p_war > 0 && cliOr.p_war < 1);
  console.log("ok   CLI status + oracle");

  // 3. MCP server stdio JSON-RPC
  const mcp = spawn(process.execPath, ["bin/mcp-server.mjs"], { env: { ...env, ESCALATION_URL: BASE }, stdio: ["pipe", "pipe", "pipe"] });
  const lines = [];
  mcp.stdout.on("data", d => { for (const l of String(d).split("\n")) if (l.trim()) lines.push(JSON.parse(l)); });
  const rpc = (id, method, params = {}) => mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");

  rpc(1, "initialize");
  rpc(2, "tools/list");
  rpc(3, "tools/call", { name: "probe_escalation_model", arguments: { J2: "high", J8: "low" } });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("mcp timeout")), 5000);
    const iv = setInterval(() => { if (lines.length >= 3) { clearInterval(iv); clearTimeout(t); resolve(); } }, 50);
  });
  mcp.kill();

  const listRes = lines.find(x => x.id === 2)?.result?.tools || [];
  assert.equal(listRes.length, 4);
  const callRes = JSON.parse(lines.find(x => x.id === 3)?.result?.content?.[0]?.text || "{}");
  assert.ok(callRes.p_war > 0);
  console.log("ok   MCP server (initialize, 4 tools, probe_escalation_model)");
} finally {
  srv.kill();
  rmSync(tmpLedger, { force: true });
}
