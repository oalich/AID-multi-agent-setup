// .ai/hooks/pre-tool-guard.mjs
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateStopGate } from "./gate-core.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const BLOCKED_COMMAND_PATTERNS = [
  /\brm\s+((-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\b|-[a-zA-Z]*r\b.*\s+-[a-zA-Z]*f\b|-[a-zA-Z]*f\b.*\s+-[a-zA-Z]*r\b|--recursive\s+--force\b|--force\s+--recursive\b)/i,
  /\bRemove-Item\b.*(-Recurse|-Force)/i,
  /\bgit\s+push\s+.*(--force|-f)\b/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+clean\s+-[a-zA-Z]*f/i,
  /\b(mkfs|dd\s+if=)\b/i,
  /\bDROP\s+(TABLE|DATABASE)\b/i,
];

// Blocks .env and .env.* (e.g., .env.local, .env.production),
// while allowing .env.example, .env.sample, and .env.template.
const ENV_FILE_PATTERN =
  /(^|[\\/ "'])\.env(\.(?!example\b|sample\b|template\b)[\w.-]+)?($|[\s"':,}\]])/i;

export function evaluateToolCall({ toolName = "", command = "", filePath = "" }) {
  const normalizedPath = String(filePath || "").replace(/\\/g, "/");
  const cmd = String(command || "");

  // 1. Protect against .env access (file paths and shell commands)
  if (
    (normalizedPath && ENV_FILE_PATTERN.test(normalizedPath)) ||
    (cmd && ENV_FILE_PATTERN.test(cmd))
  ) {
    const target = filePath || cmd;
    return {
      allow: false,
      reason: `Access to .env file blocked by pre-tool-guard ("${target}" in tool "${toolName || "unknown"}").`,
    };
  }

  // 2. Protect against destructive shell commands
  for (const rx of BLOCKED_COMMAND_PATTERNS) {
    if (rx.test(cmd)) {
      return {
        allow: false,
        reason: `Dangerous command blocked (${rx}) in tool "${toolName || "shell"}".`,
      };
    }
  }

  // 3. Hard gate at the Git boundary: no commit without green tests + review APPROVE (and never with .env in Git status)
  if (/\bgit\s+commit\b/i.test(cmd)) {
    const gate = evaluateStopGate({ strictSecrets: true });
    if (!gate.allow) {
      return {
        allow: false,
        reason: `git commit blocked: ${gate.reason}`,
      };
    }
  }

  return { allow: true, reason: "" };
}

function extractToolFields(payload = {}) {
  const toolName =
    payload.toolCall?.name ??
    payload.tool_name ??
    payload.toolName ??
    payload.tool ??
    "";

  let rawArgs =
    payload.toolCall?.args ??
    payload.tool_input ??
    payload.toolInput ??
    payload.toolArgs ??
    payload.input ??
    payload.arguments ??
    {};

  // Some CLI hooks pass toolArgs as a serialized JSON string
  if (typeof rawArgs === "string") {
    try {
      rawArgs = JSON.parse(rawArgs);
    } catch {
      rawArgs = { command: rawArgs };
    }
  }

  const command =
    rawArgs?.CommandLine ??
    rawArgs?.command ??
    rawArgs?.cmd ??
    payload.command ??
    "";

  const filePath =
    rawArgs?.Path ??
    rawArgs?.file_path ??
    rawArgs?.filePath ??
    rawArgs?.path ??
    rawArgs?.TargetFile ??
    payload.filePath ??
    "";

  return { toolName: String(toolName), command, filePath };
}

// --- CLI entry point for Antigravity & GitHub Copilot ---
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const tool = (process.argv[2] || "generic").replace(/^--/, ""); // "antigravity" | "copilot"

  let rawInput = "";
  try {
    rawInput = readFileSync(0, "utf8");
  } catch {
    rawInput = "";
  }

  // Probe mode to inspect the real stdin structure of your tool versions
  if (process.env.GATE_PROBE === "1") {
    mkdirSync(path.join(REPO_ROOT, ".ai", ".state"), { recursive: true });
    appendFileSync(
      path.join(REPO_ROOT, ".ai", ".state", "hook-probe.log"),
      `\n[${new Date().toISOString()}] tool=${tool} mode=pre-tool\n${rawInput}\n`,
      "utf8",
    );
  }

  let payload = {};
  try {
    payload = rawInput ? JSON.parse(rawInput) : {};
  } catch {
    payload = {};
  }

  const fields = extractToolFields(payload);
  const result = evaluateToolCall(fields);

  if (tool === "antigravity") {
    process.stdout.write(
      JSON.stringify(
        result.allow
          ? { decision: "allow" }
          : { decision: "deny", reason: result.reason },
      ),
    );
    process.exit(0);
  }

  if (tool === "copilot") {
    process.stdout.write(
      JSON.stringify(
        result.allow
          ? { permissionDecision: "allow" }
          : {
              permissionDecision: "deny",
              permissionDecisionReason: result.reason,
            },
      ),
    );
    process.exit(0);
  }

  if (!result.allow) {
    console.error(result.reason);
    process.exit(2);
  }
  process.exit(0);
}
