#!/usr/bin/env node
// Zero-dependency MCP server (JSON-RPC 2.0 over stdio) for Escalation Ledger.
import { createInterface } from "node:readline";

const BASE = (process.env.ESCALATION_URL || "https://escalation-ledger.onrender.com").replace(/\/$/, "");
const API_KEY = process.env.ESCALATION_API_KEY || "";

const TOOLS = [
  {
    name: "get_status",
    description: "Get Escalation Ledger status, payer wallet, payment network, model info, and daily budget.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_prospective_forecasts",
    description: "List the 24 frozen prospective conflict forecasts (p_v3) for 12 state pairs.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "probe_escalation_model",
    description: "Probe the frozen v3 ordinal logit conflict model with 3 qualitative levers (low/mid/high). Free.",
    inputSchema: {
      type: "object",
      properties: {
        J2: { type: "string", enum: ["low", "mid", "high"], description: "Defender's stakes" },
        J8: { type: "string", enum: ["low", "mid", "high"], description: "Attacker's military quality" },
        J7: { type: "string", enum: ["low", "mid", "high"], description: "Ruler's risk if defeated" },
      },
    },
  },
  {
    name: "assess_crisis",
    description: "Run a live crisis escalation assessment (buys NEWS_SEARCH, FACT_CHECK pinned to livecert, and SANCTIONS_SCREENING_MATCH on Telegraph).",
    inputSchema: {
      type: "object",
      required: ["attacker", "defender"],
      properties: {
        attacker: { type: "string" },
        defender: { type: "string" },
        topic: { type: "string", default: "military tension" },
      },
    },
  },
];

async function api(path, method = "GET", body = null) {
  const headers = { "Content-Type": "application/json" };
  if (API_KEY) headers["X-API-Key"] = API_KEY;
  const r = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${j.error || JSON.stringify(j)}`);
  return j;
}

async function callTool(name, args = {}) {
  if (name === "get_status") return api("/api/status");
  if (name === "list_prospective_forecasts") return (await api("/api/play/init")).cases;
  if (name === "probe_escalation_model") return api("/api/play/oracle", "POST", { levers: { J2: args.J2 || "mid", J8: args.J8 || "mid", J7: args.J7 || "mid" } });
  if (name === "assess_crisis") {
    const draft = await api("/api/assess-simple", "POST", { attacker_name: args.attacker, defender_name: args.defender, topic: args.topic || "military tension" });
    return api("/api/confirm-simple", "POST", { draft_id: draft.draft_id, codes: { triggr: draft.codes.triggr, issue: draft.codes.issue, pc: draft.codes.pc } });
  }
  throw new Error(`Unknown tool: ${name}`);
}

const send = obj => process.stdout.write(JSON.stringify(obj) + "\n");

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", async line => {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === undefined) return; // notification (e.g. notifications/initialized)
  try {
    if (req.method === "initialize") {
      return send({ jsonrpc: "2.0", id: req.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "escalation-ledger", version: "0.1.0" } } });
    }
    if (req.method === "ping") return send({ jsonrpc: "2.0", id: req.id, result: {} });
    if (req.method === "tools/list") return send({ jsonrpc: "2.0", id: req.id, result: { tools: TOOLS } });
    if (req.method === "tools/call") {
      const data = await callTool(req.params?.name, req.params?.arguments || {});
      return send({ jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] } });
    }
    send({ jsonrpc: "2.0", id: req.id, error: { code: -32601, message: `Method not found: ${req.method}` } });
  } catch (e) {
    send({ jsonrpc: "2.0", id: req.id, error: { code: -32000, message: e.message } });
  }
});
