#!/usr/bin/env node
// .ai/hooks/doctor.mjs — Preflight-Check für das Multi-Tool AI Agent Setup
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeDiffState } from "./gate-core.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const REQUIRED_FILES = [
  "AGENTS.md",
  ".ai/memory/MEMORY.md",
  ".ai/playbooks/feature-loop.md",
  ".ai/prompts/planner.md",
  ".ai/prompts/researcher.md",
  ".ai/prompts/developer.md",
  ".ai/prompts/reviewer.md",
];

const JSON_CONFIG_FILES = [
  ".agents/hooks.json",
  ".github/hooks/guardrails.json",
  ".github/hooks/review-gate.json",
  ".opencode/tsconfig.json",
];

export function runDoctor() {
  const results = [];
  const add = (name, ok, detail) => results.push({ name, ok, detail });

  // 1. Node.js-Version (>= 18)
  const nodeVersion = process.versions.node;
  const major = Number.parseInt(nodeVersion.split(".")[0], 10);
  add(
    "Node.js >= 18",
    Number.isFinite(major) && major >= 18,
    `v${nodeVersion}`,
  );

  // 2. Git & Git-Repository
  let isGitRepo = false;
  try {
    const gitVer = execFileSync("git", ["--version"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    const inTree = execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    isGitRepo = inTree === "true";
    add("Git & Repository", isGitRepo, `${gitVer} (work-tree: ${inTree})`);
  } catch (err) {
    add("Git & Repository", false, err.message.split(/\r?\n/)[0]);
  }

  // 3. .gitignore enthält .ai/.state/
  const gitignorePath = path.join(REPO_ROOT, ".gitignore");
  if (!existsSync(gitignorePath)) {
    add(".gitignore (.ai/.state/)", false, ".gitignore fehlt im Repo-Root.");
  } else {
    const gitignore = readFileSync(gitignorePath, "utf8");
    const hasStateIgnore = /^\s*\.ai\/\.state\/?\s*$/m.test(gitignore);
    add(
      ".gitignore (.ai/.state/)",
      hasStateIgnore,
      hasStateIgnore
        ? ".ai/.state/ ist ignoriert."
        : "Eintrag '.ai/.state/' fehlt in .gitignore.",
    );
  }

  // 4. Kern-Dateien vorhanden
  const missingCore = REQUIRED_FILES.filter(
    (rel) => !existsSync(path.join(REPO_ROOT, rel)),
  );
  add(
    "Kern-Dateien (AGENTS.md & .ai/)",
    missingCore.length === 0,
    missingCore.length === 0
      ? `${REQUIRED_FILES.length}/${REQUIRED_FILES.length} vorhanden.`
      : `Fehlend: ${missingCore.join(", ")}`,
  );

  // 5. Hook-Skripte Syntax-Check (node --check)
  const hooksDir = path.join(REPO_ROOT, ".ai", "hooks");
  const hookScripts = existsSync(hooksDir)
    ? readdirSync(hooksDir)
        .filter((f) => f.endsWith(".mjs"))
        .sort()
    : [];
  const brokenScripts = [];
  for (const file of hookScripts) {
    const res = spawnSync(process.execPath, ["--check", path.join(hooksDir, file)], {
      encoding: "utf8",
    });
    if (res.status !== 0) {
      brokenScripts.push(file);
    }
  }
  add(
    "Hook-Skripte (.ai/hooks/*.mjs)",
    hookScripts.length > 0 && brokenScripts.length === 0,
    brokenScripts.length === 0
      ? `${hookScripts.length} Skripte syntaktisch OK.`
      : `Syntaxfehler in: ${brokenScripts.join(", ")}`,
  );

  // 6. Adapter-JSON-Konfigurationen valide
  const invalidJson = [];
  let checkedJson = 0;
  for (const rel of JSON_CONFIG_FILES) {
    const abs = path.join(REPO_ROOT, rel);
    if (!existsSync(abs)) continue;
    checkedJson += 1;
    try {
      JSON.parse(readFileSync(abs, "utf8"));
    } catch {
      invalidJson.push(rel);
    }
  }
  add(
    "Adapter-JSON-Konfigurationen",
    checkedJson > 0 && invalidJson.length === 0,
    invalidJson.length === 0
      ? `${checkedJson} JSON-Dateien valide.`
      : `Ungültiges JSON: ${invalidJson.join(", ")}`,
  );

  // 7. Keine ungeschützten .env-Dateien im Git-Status
  if (isGitRepo) {
    try {
      const diff = computeDiffState();
      const leaked = diff.sensitiveEnvFiles ?? [];
      add(
        "Secret-Leak-Check (.env)",
        leaked.length === 0,
        leaked.length === 0
          ? "Keine ungeschützten .env-Dateien im Git-Status."
          : `Ungeschützt gefunden: ${leaked.join(", ")}`,
      );
    } catch (err) {
      add("Secret-Leak-Check (.env)", false, err.message.split(/\r?\n/)[0]);
    }
  }

  const ok = results.every((r) => r.ok);
  return { ok, results };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const { ok, results } = runDoctor();
  for (const r of results) {
    const tag = r.ok ? "[PASS]" : "[FAIL]";
    console.log(`${tag} ${r.name}: ${r.detail}`);
  }
  process.exit(ok ? 0 : 1);
}
