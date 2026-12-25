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

// Debug-Logging zum Verifizieren der exakten Tool-Payloads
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

// Fall A: SubagentStop -> Review-Verdict automatisch aus Subagent-Output erfassen
if (mode === "subagent-stop") {
  // ANNAHME: Feldnamen je nach Tool-Version per GATE_PROBE=1 verifizieren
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

// Fall B: Stop / AgentStop -> Gate prüfen
// In Antigravity pausiert ein Turn auch, während ein Subagent noch im Hintergrund läuft (fullyIdle: false),
// oder endet durch Nutzerabbruch / Fehler / Limits (terminationReason !== "NO_TOOL_CALL").
// Nur bei regulärem Turn-Abschluss ("NO_TOOL_CALL" bzw. fehlendem Feld in lokalen Tests) blockieren.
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
    // Antigravity Stop-Vertrag: jeder Wert ungleich "continue" erlaubt das Stoppen
    process.stdout.write(JSON.stringify({ decision: "allow" }));
  } else {
    process.stdout.write(JSON.stringify({ continue: true }));
  }
  process.exit(0);
}

if (tool === "antigravity") {
  // Antigravity Stop-Vertrag: "continue" blockiert den Stop und injiziert reason
  process.stdout.write(
    JSON.stringify({ decision: "continue", reason: result.reason })
  );
  process.exit(0);
}

if (tool === "copilot") {
  // Copilot agentStop: JSON-Block + klarer Grund für den Agenten
  process.stdout.write(
    JSON.stringify({ continue: false, decision: "block", reason: result.reason })
  );
  process.exit(0);
}

// Generischer Fallback
console.error(result.reason);
process.exit(2);
