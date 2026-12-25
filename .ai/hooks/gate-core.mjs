// .ai/hooks/gate-core.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STATE_DIR = path.join(REPO_ROOT, ".ai", ".state");
const STATE_FILE = path.join(STATE_DIR, "gate-state.json");
const MAX_STOP_BLOCKS = 3; // Schutz gegen Endlosschleifen & Token-Burn

// Erkennt sensible .env-Dateien (z. B. .env, .env.local, sub/.env.prod),
// erlaubt aber .env.example, .env.sample und .env.template.
const SENSITIVE_ENV_PATH_RX =
  /(^|\/)\.env(\.(?!example\b|sample\b|template\b)[\w.-]+)?$/i;

function extractStatusPaths(line) {
  const raw = line.slice(3).trim();
  const target = raw.includes(" -> ") ? raw.split(" -> ").pop() : raw;
  return [target.replace(/^"|"$/g, "").replace(/\\/g, "/")];
}

function runGit(args) {
  return execFileSync("git", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function computeDiffState() {
  const statusLines = runGit(["status", "--porcelain=v1"])
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .filter((line) => !line.slice(3).replace(/\\/g, "/").startsWith(".ai/.state/"));

  if (statusLines.length === 0) {
    return {
      hasChanges: false,
      diffHash: null,
      changedCount: 0,
      sensitiveEnvFiles: [],
    };
  }

  const sensitiveEnvSet = new Set();
  for (const line of statusLines) {
    const statusCode = line.slice(0, 2);
    // Löschungen einer .env-Datei (z. B. Aufräumen) nicht blockieren
    if (statusCode === "D " || statusCode === " D") continue;
    for (const relPath of extractStatusPaths(line)) {
      if (SENSITIVE_ENV_PATH_RX.test(relPath)) {
        sensitiveEnvSet.add(relPath);
      }
    }
  }

  const hash = createHash("sha256");
  hash.update(statusLines.join("\n"));

  // Diff getrackter Dateien (Fallback, falls Repo noch keinen Commit/HEAD hat)
  try {
    hash.update(runGit(["diff", "HEAD"]));
  } catch {
    hash.update(runGit(["diff"]));
  }

  // Inhalte neuer, noch ungetrackter Dateien einbeziehen
  const untracked = runGit(["ls-files", "--others", "--exclude-standard"])
    .split(/\r?\n/)
    .map((f) => f.trim())
    .filter((f) => f && !f.replace(/\\/g, "/").startsWith(".ai/.state/"))
    .sort();

  for (const relPath of untracked) {
    const normalizedRel = relPath.replace(/\\/g, "/");
    if (SENSITIVE_ENV_PATH_RX.test(normalizedRel)) {
      sensitiveEnvSet.add(normalizedRel);
    }
    hash.update(`\n---UNTRACKED:${relPath}---\n`);
    const absPath = path.join(REPO_ROOT, relPath);
    if (existsSync(absPath) && statSync(absPath).isFile()) {
      hash.update(readFileSync(absPath));
    }
  }

  return {
    hasChanges: true,
    diffHash: hash.digest("hex").slice(0, 16),
    changedCount: statusLines.length,
    sensitiveEnvFiles: [...sensitiveEnvSet].sort(),
  };
}

function loadState() {
  if (!existsSync(STATE_FILE)) return {};
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveState(state) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

export function recordVerify(cmdArgs) {
  if (!cmdArgs.length) {
    throw new Error("Verifikationsbefehl fehlt. Nutzung: verify -- <befehl>");
  }

  const res = spawnSync(cmdArgs[0], cmdArgs.slice(1), {
    cwd: REPO_ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  const exitCode = res.status ?? 1;
  const { diffHash } = computeDiffState();
  const state = loadState();

  state.verify = {
    diffHash,
    status: exitCode === 0 ? "PASS" : "FAIL",
    command: cmdArgs.join(" "),
    at: new Date().toISOString(),
  };
  saveState(state);
  return exitCode;
}

export function recordReview(verdict) {
  const allowed = new Set(["APPROVE", "REVISE_CODE", "REPLAN_ARCHITECTURE"]);
  if (!allowed.has(verdict)) {
    throw new Error(`Ungültiges Verdict: ${verdict}`);
  }

  const { diffHash } = computeDiffState();
  const state = loadState();

  state.review = {
    diffHash,
    verdict,
    at: new Date().toISOString(),
  };
  saveState(state);
}

export function parseVerdictFromText(text = "") {
  const match = String(text).match(
    /^\s*VERDICT:\s*(APPROVE|REVISE_CODE|REPLAN_ARCHITECTURE)\b/m
  );
  return match ? match[1] : null;
}

export function evaluateStopGate({ strictSecrets = false } = {}) {
  let diff;
  try {
    diff = computeDiffState();
  } catch (err) {
    return {
      allow: true,
      reason: `Kein Git-Repository oder Git-Fehler (fail-open): ${err.message}`,
    };
  }

  // Reine Fragen / Read-Only-Research niemals blockieren
  if (!diff.hasChanges) {
    return { allow: true, reason: "Keine Code-Änderungen vorhanden." };
  }

  const envLeakMessage =
    diff.sensitiveEnvFiles?.length > 0
      ? `Sensible .env-Datei im Git-Status gefunden (nicht in .gitignore oder gestagt): ${diff.sensitiveEnvFiles.join(", ")}. Bitte in .gitignore aufnehmen und ggf. per "git rm --cached" aus dem Index entfernen.`
      : null;

  // Bei git commit (strictSecrets) niemals durch MAX_STOP_BLOCKS aushebelbar
  if (strictSecrets && envLeakMessage) {
    return {
      allow: false,
      reason: envLeakMessage,
    };
  }

  const state = loadState();

  // Sicherheitsabbruch gegen Endlosschleifen
  const prevBlocks =
    state.stopBlocks?.diffHash === diff.diffHash ? state.stopBlocks.count : 0;
  if (prevBlocks >= MAX_STOP_BLOCKS) {
    return {
      allow: true,
      reason: `Abbruch-Schutz: Maximale Gate-Blockierungen (${MAX_STOP_BLOCKS}) für Stand ${diff.diffHash} erreicht. Bitte Konflikt dem Nutzer melden.`,
    };
  }

  const missing = [];
  if (envLeakMessage) {
    missing.push(envLeakMessage);
  }
  if (state.verify?.diffHash !== diff.diffHash || state.verify?.status !== "PASS") {
    missing.push(
      `Grüner Verifikationslauf fehlt für aktuellen Diff (${diff.diffHash}). Führe Tests über "node .ai/hooks/gate-core.mjs verify -- <test-befehl>" aus.`
    );
  }
  if (state.review?.diffHash !== diff.diffHash || state.review?.verdict !== "APPROVE") {
    const current = state.review?.diffHash === diff.diffHash ? state.review.verdict : "KEIN_REVIEW";
    missing.push(
      `Review-Gate nicht erfüllt (aktuell: ${current} für Diff ${diff.diffHash}). Starte den reviewer-Subagenten und behebe ggf. Findings.`
    );
  }

  if (missing.length === 0) {
    return {
      allow: true,
      reason: `Gate bestanden (Diff ${diff.diffHash}: Tests PASS, Review APPROVE).`,
    };
  }

  state.stopBlocks = { diffHash: diff.diffHash, count: prevBlocks + 1 };
  saveState(state);

  return {
    allow: false,
    reason: `Abschluss blockiert (${prevBlocks + 1}/${MAX_STOP_BLOCKS}): ${missing.join(" | ")}`,
  };
}

// --- CLI-Einstiegspunkt ---
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const [, , cmd, ...rest] = process.argv;
  if (cmd === "verify") {
    const sep = rest.indexOf("--");
    const cmdArgs = sep >= 0 ? rest.slice(sep + 1) : rest;
    process.exit(recordVerify(cmdArgs));
  } else if (cmd === "review") {
    const verdict = rest[0];
    recordReview(verdict);
    console.log(`Review-Status gespeichert: ${verdict}`);
  } else if (cmd === "check") {
    const res = evaluateStopGate();
    console.log(res.reason);
    process.exit(res.allow ? 0 : 1);
  } else {
    console.error("Nutzung: gate-core.mjs <verify -- cmd | review VERDICT | check>");
    process.exit(2);
  }
}
