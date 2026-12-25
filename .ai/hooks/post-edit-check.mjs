// .ai/hooks/post-edit-check.mjs
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const EDIT_TOOL_RX = /(edit|write|replace|patch|create|modify|insert|multiedit)/i;
const IGNORED_PATH_RX = /(^|\/)(\.git|\.ai\/\.state|node_modules|dist|build|target|out)\//i;
const JSONC_PATH_RX = /(^|\/)(tsconfig[^/]*\.json|jsconfig[^/]*\.json|\.vscode\/[^/]+\.json)$/i;

const LINTER_TIMEOUT_MS = 5000;
const MAX_FEEDBACK_LINES = 15;
const MAX_TEXT_BYTES = 1024 * 1024; // 1 MB

function resolveLocalBin(name) {
  const binName = process.platform === "win32" ? `${name}.cmd` : name;
  const candidate = path.join(REPO_ROOT, "node_modules", ".bin", binName);
  return existsSync(candidate) ? candidate : null;
}

function truncateLines(text, maxLines = MAX_FEEDBACK_LINES) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length <= maxLines) return lines.join("\n");
  return `${lines.slice(0, maxLines).join("\n")}\n... (+${lines.length - maxLines} weitere Zeilen)`;
}

function checkConflictMarkers(content) {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (/^(<<<<<<<\s|=======$|>>>>>>>\s)/.test(lines[i])) {
      return `Git-Konfliktmarker in Zeile ${i + 1} gefunden.`;
    }
  }
  return null;
}

function checkJsonSyntax(relPath, content) {
  if (JSONC_PATH_RX.test(relPath)) return null;
  try {
    JSON.parse(content);
    return null;
  } catch (err) {
    return `Ungültiges JSON: ${err.message}`;
  }
}

function checkYamlTabs(content) {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\t+/.test(lines[i])) {
      return `YAML-Einrückung mit Tabulator in Zeile ${i + 1} (ungültig).`;
    }
  }
  return null;
}

function checkNodeModuleSyntax(absPath) {
  const res = spawnSync(process.execPath, ["--check", absPath], {
    encoding: "utf8",
    timeout: LINTER_TIMEOUT_MS,
  });
  if (res.status !== 0) {
    const out = truncateLines(res.stderr || res.stdout || "Syntaxfehler");
    return `Node-Syntaxfehler:\n${out}`;
  }
  return null;
}

function runOptionalFrontendLinter(absPath) {
  // Bevorzuge Biome (sehr schnell), sonst lokales ESLint – niemals npx!
  const biomeBin = resolveLocalBin("biome");
  if (biomeBin) {
    const res = spawnSync(biomeBin, ["lint", "--no-errors-on-unmatched", absPath], {
      encoding: "utf8",
      timeout: LINTER_TIMEOUT_MS,
      shell: process.platform === "win32",
    });
    if (res.status !== 0 && !res.error) {
      return `Biome-Befund:\n${truncateLines(res.stdout || res.stderr)}`;
    }
    return null;
  }

  const eslintBin = resolveLocalBin("eslint");
  if (eslintBin) {
    const res = spawnSync(eslintBin, ["--no-warn-ignored", "--format", "compact", absPath], {
      encoding: "utf8",
      timeout: LINTER_TIMEOUT_MS,
      shell: process.platform === "win32",
    });
    if (res.status !== 0 && !res.error) {
      return `ESLint-Befund:\n${truncateLines(res.stdout || res.stderr)}`;
    }
  }

  return null;
}

export function runPostEditCheck({ toolName = "", filePath = "" }) {
  // Read-only-Tools überspringen, falls toolName im Payload vorhanden ist
  if (toolName && !EDIT_TOOL_RX.test(String(toolName))) {
    return { ok: true, skipped: true, findings: [] };
  }

  if (!filePath) {
    return { ok: true, skipped: true, findings: [] };
  }

  const absPath = path.resolve(REPO_ROOT, filePath);
  const relPath = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");

  if (!existsSync(absPath) || IGNORED_PATH_RX.test(relPath)) {
    return { ok: true, skipped: true, findings: [] };
  }

  let stat;
  try {
    stat = statSync(absPath);
  } catch {
    return { ok: true, skipped: true, findings: [] };
  }
  if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) {
    return { ok: true, skipped: true, findings: [] };
  }

  const ext = path.extname(absPath).toLowerCase();
  const findings = [];

  // 1. Text-Basischecks (schnell, 0 externe Abhängigkeiten)
  let content = "";
  try {
    content = readFileSync(absPath, "utf8");
  } catch {
    return { ok: true, skipped: true, findings: [] };
  }

  const conflict = checkConflictMarkers(content);
  if (conflict) findings.push(conflict);

  // 2. Dateityp-spezifische Schnellchecks
  if (ext === ".json") {
    const err = checkJsonSyntax(relPath, content);
    if (err) findings.push(err);
  } else if (ext === ".yml" || ext === ".yaml") {
    const err = checkYamlTabs(content);
    if (err) findings.push(err);
  } else if (ext === ".mjs" || ext === ".cjs") {
    const err = checkNodeModuleSyntax(absPath);
    if (err) findings.push(err);
  }

  // 3. Optionaler lokaler Frontend-Linter (nur falls lokal installiert)
  if ([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].includes(ext)) {
    const lintFinding = runOptionalFrontendLinter(absPath);
    if (lintFinding) findings.push(lintFinding);
  }

  // Hinweis: .java / .kt / .scss werden hier bewusst nicht kompiliert (zu langsam pro Edit -> gate-core.mjs verify)

  return {
    ok: findings.length === 0,
    skipped: false,
    file: relPath,
    findings,
  };
}

function extractEditFields(payload = {}) {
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

  if (typeof rawArgs === "string") {
    try {
      rawArgs = JSON.parse(rawArgs);
    } catch {
      rawArgs = {};
    }
  }

  const filePath =
    rawArgs?.Path ??
    rawArgs?.file_path ??
    rawArgs?.filePath ??
    rawArgs?.path ??
    rawArgs?.TargetFile ??
    rawArgs?.AbsolutePath ??
    payload.filePath ??
    "";

  return { toolName: String(toolName), filePath };
}

// --- CLI-Einstiegspunkt für Antigravity & GitHub Copilot ---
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

  if (process.env.GATE_PROBE === "1") {
    mkdirSync(path.join(REPO_ROOT, ".ai", ".state"), { recursive: true });
    appendFileSync(
      path.join(REPO_ROOT, ".ai", ".state", "hook-probe.log"),
      `\n[${new Date().toISOString()}] tool=${tool} mode=post-edit\n${rawInput}\n`,
      "utf8"
    );
  }

  let payload = {};
  try {
    payload = rawInput ? JSON.parse(rawInput) : {};
  } catch {
    payload = {};
  }

  const fields = extractEditFields(payload);
  const result = runPostEditCheck(fields);

  if (result.ok) {
    if (tool === "antigravity") {
      process.stdout.write("{}");
    } else if (tool === "copilot") {
      process.stdout.write(JSON.stringify({ continue: true }));
    }
    process.exit(0);
  }

  const message = `post-edit-check (${result.file}):\n- ${result.findings.join("\n- ")}`;

  if (tool === "antigravity") {
    // Antigravity PostToolUse-Vertrag: nur {} oder { overwriteResult }
    process.stdout.write(
      JSON.stringify({
        overwriteResult: `Datei geändert, aber Prüfhinweise gefunden:\n${message}`,
      })
    );
    process.exit(0);
  }

  if (tool === "copilot") {
    process.stdout.write(
      JSON.stringify({
        continue: true,
        additionalContext: message,
      })
    );
    process.exit(0);
  }

  console.warn(message);
  process.exit(0);
}