// .ai/hooks/adapter-stop.mjs
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluateStopGate,
  parseVerdictFromText,
  recordReview,
} from "./gate-core.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const mode = process.argv[2] || "stop"; // "stop" | "subagent-stop"
const tool = process.argv[3] || "generic"; // "antigravity" | "copilot"

let rawInput = "";
try {
  rawInput = readFileSync(0, "utf8");
} catch {
  rawInput = "";
}

// Debug logging to verify exact tool payloads
if (process.env.GATE_PROBE === "1") {
  mkdirSync(path.join(REPO_ROOT, ".ai", ".state"), { recursive: true });
  appendFileSync(
    path.join(REPO_ROOT, ".ai", ".state", "hook-probe.log"),
    `\n[${new Date().toISOString()}] tool=${tool} mode=${mode}\n${rawInput}\n`,
    "utf8"
  );
}

let payload = {};
try {
  const parsed = rawInput ? JSON.parse(rawInput) : {};
  payload = parsed && typeof parsed === "object" ? parsed : {};
} catch {
  payload = {};
}

// Case A: SubagentStop -> Automatically capture review verdict from subagent output
if (mode === "subagent-stop") {
  // Verify field names for your tool version via GATE_PROBE=1 if needed
  const agentName = String(
    payload.agentName ?? payload.agent_name ?? payload.subagent ?? ""
  ).toLowerCase();
  const outputText =
    payload.output ?? payload.result ?? payload.last_assistant_message ?? "";

  if (agentName.includes("reviewer") || parseVerdictFromText(outputText)) {
    const verdict = parseVerdictFromText(outputText);
    if (verdict) {
      recordReview(verdict);
    }
  }
  process.stdout.write(JSON.stringify({ continue: true }));
  process.exit(0);
}

// Case B: Stop / AgentStop -> Evaluate completion gate
// In Antigravity, a turn also pauses while a background subagent is still running (fullyIdle: false),
// or terminates due to user cancel / error / limits (terminationReason !== "NO_TOOL_CALL").
// Only block on normal turn completion ("NO_TOOL_CALL", or missing field in local smoke tests).
if (
  tool === "antigravity" &&
  (payload.fullyIdle === false ||
    (payload.terminationReason &&
      payload.terminationReason !== "NO_TOOL_CALL"))
) {
  process.stdout.write(JSON.stringify({ decision: "allow" }));
  process.exit(0);
}

const result = evaluateStopGate();

if (result.allow) {
  if (tool === "antigravity") {
    // Antigravity Stop contract: any value other than "continue" allows stopping
    process.stdout.write(JSON.stringify({ decision: "allow" }));
  } else {
    process.stdout.write(JSON.stringify({ continue: true }));
  }
  process.exit(0);
}

if (tool === "antigravity") {
  // Antigravity Stop contract: "continue" blocks termination and injects reason
  process.stdout.write(
    JSON.stringify({ decision: "continue", reason: result.reason })
  );
  process.exit(0);
}

if (tool === "copilot") {
  // Copilot agentStop: JSON block + clear reason for the agent
  process.stdout.write(
    JSON.stringify({ continue: false, decision: "block", reason: result.reason })
  );
  process.exit(0);
}

// Generic fallback
console.error(result.reason);
process.exit(2);
