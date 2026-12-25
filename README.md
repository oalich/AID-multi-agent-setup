# Multi-Tool AI Agent Setup (Antigravity, OpenCode, GitHub Copilot)

This repository provides a reusable, **tool-agnostic multi-agent setup** for AI-assisted software engineering. All role prompts, playbooks, project knowledge, and safety/quality hooks live in one central location (`.ai/`) and are shared across **Google Antigravity**, **OpenCode**, and **GitHub Copilot** via thin adapters.

## Table of Contents

- [1. What This Repository Solves](#1-what-this-repository-solves)
  - [Single Source of Truth (`.ai/`)](#single-source-of-truth-ai)
  - [Role Model & Feature Loop](#role-model--feature-loop)
  - [Guardrails & Hard Gates](#guardrails--hard-gates)
- [2. Installation & Setup](#2-installation--setup)
  - [Prerequisites](#prerequisites)
  - [Directory Structure (Current State)](#directory-structure-current-state)
  - [Rollout into Your Target Repository](#rollout-into-your-target-repository)
  - [5-Minute Smoke Test (Local Terminal)](#5-minute-smoke-test-local-terminal)
- [3. Day-to-Day Usage](#3-day-to-day-usage)
  - [Automatic Routing](#automatic-routing)
  - [Operating the Verification & Review Gate](#operating-the-verification--review-gate)
  - [Maintaining Project Knowledge](#maintaining-project-knowledge)

---

## 1. What This Repository Solves

### Single Source of Truth (`.ai/`)
Instead of maintaining prompts, rules, and guardrails separately for each AI tool, this setup strictly separates:
- **Shared Core (`AGENTS.md` + `.ai/`):** Orchestrator rules, role prompts, feature-loop playbook, project memory, and cross-platform Node.js hooks.
- **Tool Adapters (`.agents/`, `.opencode/`, `.github/`):** Minimal wrappers that only satisfy each tool's configuration format and point directly to `.ai/`.

### Role Model & Feature Loop
A coordinating **Orchestrator** (Primary Agent) delegates non-trivial tasks to four specialized subagents:

| Role | Mode | Responsibility |
| :--- | :--- | :--- |
| **`researcher`** | Read-Only | Analyzes codebase, contracts, tests, and `.ai/memory/MEMORY.md`; returns verified facts (`file:line`) and marks unknowns as `UNVERIFIED`. |
| **`planner`** | No Code | Creates an execution plan with **disjoint work packages (`WP-x`)**, acceptance criteria, and verification commands (`READY_FOR_DEV` / `NEEDS_RESEARCH`). |
| **`developer`** | Scoped Write | Implements its assigned work package cleanly and minimally, adds tests, and runs verification commands honestly (`READY_FOR_REVIEW` / `BLOCKED`). |
| **`reviewer`** | Read-Only | Reviews the real `git diff` independently against the plan and acceptance criteria, starting line 1 with a binding verdict (`APPROVE`, `REVISE_CODE`, `REPLAN_ARCHITECTURE`). |

```text
User Request
     │
     ▼
[Orchestrator] ──► [researcher] (parallel if needed) ──► [planner]
                                                             │
                                                           Plan
                                                             ▼
                           ┌──► [developer] ◄────────────────┐
                           │         │                       │
                           │    Code + Tests            REVISE_CODE
                           │         ▼                    (max. 3x)
                           │    [reviewer] ──────────────────┘
                           │         │
                           │         ├── REPLAN_ARCHITECTURE ──► back to [planner] (max. 1x)
                           │         │
                           │         └── APPROVE ──► Memory update & response to user
```

### Guardrails & Hard Gates
- **Pre-Tool Guard (`.ai/hooks/pre-tool-guard.mjs`):** Blocks `.env` access (file paths and shell commands while allowing `.env.example`/`.sample`/`.template`), destructive commands (`rm -rf`, `Remove-Item -Recurse/-Force`, `git push --force`, `git reset --hard`, `git clean -f`, `mkfs`, `dd if=`, `DROP TABLE|DATABASE`), and `git commit` without a passing verification and review gate (plus strict `.env` leak protection).
- **Post-Edit Check (`.ai/hooks/post-edit-check.mjs`):** Runs fast baseline checks after file edits (Git conflict markers, JSON syntax, YAML tabs, `node --check` for `.mjs`/`.cjs`, and optional local Biome/ESLint without `npx`).
- **Review & Verification Gate (`.ai/hooks/gate-core.mjs`):** Cryptographically binds test status (`PASS`) and review status (`APPROVE`) to the current `git diff` hash. Any subsequent code change automatically re-opens the gate until tests and review pass again.

---

## 2. Installation & Setup

### Prerequisites
- **Node.js** (ESM-capable, v18+)
- **Git** (for diff hashing in `gate-core.mjs`)
- At least one supported AI tool: **Google Antigravity**, **OpenCode**, or **GitHub Copilot**

### Directory Structure (Current State)

```text
repo-root/
├── AGENTS.md                           # Shared entry point & orchestrator rules for all 3 tools
├── .gitignore                          # Ignores local hook runtime state (.ai/.state/)
├── README.md                           # Main documentation (overview, setup, usage)
├── Tutorial.md                         # Hands-on tutorial & setup verification (Spring Boot simulation)
├── pre-tool-guard.test.ps1             # Quick PowerShell smoke test for pre-tool-guard.mjs
│
├── .ai/                                # Tool-agnostic core (Single Source of Truth)
│   ├── prompts/                        # Shared role prompts (referenced by all adapters)
│   │   ├── planner.md                  # Software Architect & Execution Planner (WP-x, disjoint file scopes)
│   │   ├── researcher.md               # Read-Only Codebase & Contract Analyst
│   │   ├── developer.md                # Scoped Implementation Engineer
│   │   └── reviewer.md                 # Independent Read-Only Reviewer with strict VERDICT contract
│   ├── playbooks/                      # Workflow state machines in Markdown
│   │   └── feature-loop.md             # 4-phase loop incl. parallelism, escalation & non-blocking rules
│   ├── memory/                         # Persistent project knowledge
│   │   ├── MEMORY.md                   # Compact index + hard architecture facts
│   │   └── decisions/                  # ADRs & resolved complex bugs (read on demand)
│   │       └── .gitkeep
│   ├── hooks/                          # Cross-platform hook & gate logic (Node.js ESM)
│   │   ├── doctor.mjs                  # Preflight check (Node, Git, .gitignore, hooks, JSONs, .env hygiene)
│   │   ├── pre-tool-guard.mjs          # Blocks .env access, dangerous commands & unverified git commits
│   │   ├── post-edit-check.mjs         # Fast syntax, conflict-marker & optional local lint checks
│   │   ├── gate-core.mjs               # Diff-hash-based verification & review gate (verify/review/check)
│   │   └── adapter-stop.mjs            # CLI adapter for Stop and SubagentStop hooks (Antigravity & Copilot)
│   └── .state/                         # (gitignored) Runtime state (gate-state.json, hook-probe.log)
│
├── .agents/                            # ADAPTER 1: Google Antigravity
│   ├── agents/                         # Subagent wrappers (mainAgent: false, subagent: true)
│   │   ├── planner.md
│   │   ├── researcher.md
│   │   ├── developer.md
│   │   └── reviewer.md
│   └── hooks.json                      # PreToolUse (guardrails), PostToolUse (post-edit), Stop (review-gate)
│
├── .opencode/                          # ADAPTER 2: OpenCode
│   ├── agents/                         # Subagent wrappers (mode: subagent)
│   │   ├── planner.md
│   │   ├── researcher.md
│   │   ├── developer.md
│   │   └── reviewer.md
│   ├── plugins/
│   │   └── repo-hooks.ts               # OpenCode plugin: tool.execute.before/after + session.idle review gate
│   └── tsconfig.json                   # Minimal TS config (allowJs, noEmit) for clean IDE checks
│
└── .github/                            # ADAPTER 3: GitHub Copilot
    ├── agents/                         # Custom agent wrappers (*.agent.md, user-invocable: false)
    │   ├── planner.agent.md
    │   ├── researcher.agent.md
    │   ├── developer.agent.md
    │   └── reviewer.agent.md
    └── hooks/
        ├── guardrails.json             # Runtime safety: preToolUse + postToolUse
        └── review-gate.json            # Completion gate: subagentStop + agentStop
```

### Rollout into Your Target Repository
1. **Copy files:** Copy `AGENTS.md`, `.ai/`, `.agents/`, `.opencode/`, and `.github/` into your target repository root.
2. **Update `.gitignore`:** Ensure `.ai/.state/` is listed in your `.gitignore` so runtime state and probe logs are never committed.
3. **Add project commands:** Add your concrete build, test, and lint commands **without `--watch`** to `AGENTS.md` (or `.ai/memory/MEMORY.md`).
4. **Seed project memory:** Document 3–5 hard architectural facts and recurring pitfalls of your repository in `.ai/memory/MEMORY.md`.

### 5-Minute Smoke Test (Local Terminal)

#### 0. Preflight Check (`doctor.mjs`)
```powershell
node -v
git --version
node .ai/hooks/doctor.mjs
```
All checks must report `[PASS]` and exit with code `0`.

#### A. Test Pre-Tool Guard (PowerShell)
```powershell
'{"tool_name":"bash","tool_input":{"command":"git push --force"}}' | node .ai/hooks/pre-tool-guard.mjs copilot
'{"toolCall":{"name":"read_file","args":{"Path":".env.local"}}}' | node .ai/hooks/pre-tool-guard.mjs antigravity
```
Both commands must output a `deny` JSON payload (`permissionDecision: "deny"` for Copilot, `decision: "deny"` for Antigravity).

#### B. Test Gate Core
```powershell
node .ai/hooks/gate-core.mjs check
node .ai/hooks/gate-core.mjs verify -- node -e "console.log('ok')"
node .ai/hooks/gate-core.mjs review APPROVE
node .ai/hooks/gate-core.mjs check
```
The final `check` must pass with exit code `0`.

#### C. Verify Real Tool Payloads (`GATE_PROBE=1`)
Because hook event names and `stdin`/`stdout` schemas can vary slightly across versions of Antigravity, Copilot, and OpenCode:
1. Launch your coding tool once with the environment variable `GATE_PROBE=1`.
2. Run a harmless tool call / mini task.
3. Inspect `.ai/.state/hook-probe.log` and align field names if needed in `.ai/hooks/pre-tool-guard.mjs` (`extractToolFields`), `.ai/hooks/post-edit-check.mjs` (`extractEditFields`), and `.ai/hooks/adapter-stop.mjs`.
4. Unset `GATE_PROBE` afterwards.

---

## 3. Day-to-Day Usage

### Automatic Routing
You do not need to pick subagents manually — simply send your request to the Primary Agent (Orchestrator):
- **Trivial questions / one-line fixes:** Handled directly by the Orchestrator.
- **Features, refactorings, non-trivial bugs:** The Orchestrator automatically follows `.ai/playbooks/feature-loop.md`:
  1. **Phase 1 (Analysis & Planning):** `researcher` (parallel for independent areas) → `planner` creates work packages (`WP-x`) with disjoint file boundaries. For larger changes or trade-offs, the user gate asks for your approval first.
  2. **Phase 2 (Implementation):** `developer` implements the work package strictly within its write scope. Parallel `developer` runs are only allowed for disjoint file groups or isolated Git worktrees.
  3. **Phase 3 (Independent Review):** `reviewer` inspects the real diff in a fresh Read-Only context:
     - `VERDICT: APPROVE` → proceed to Phase 4.
     - `VERDICT: REVISE_CODE` → blocking findings go back to `developer` (max. **3** iterations).
     - `VERDICT: REPLAN_ARCHITECTURE` → architecture conflict goes back to `planner` (max. **1** escalation).
     - *Optional notes (Non-Blocking)* never trigger a new iteration and are surfaced in the final summary when relevant.
  4. **Phase 4 (Completion):** Lasting insights are added to `.ai/memory/MEMORY.md` (and `.ai/memory/decisions/` if needed); you receive a structured summary including checks and open points.

### Operating the Verification & Review Gate
For tasks with code changes, the gate ensures no unverified state is finalized or committed:

```bash
# 1. Run final tests through the gate (records PASS + current diff hash)
node .ai/hooks/gate-core.mjs verify -- <your-test-command>

# 2. Record review verdict (only needed when no automatic subagent hook is active)
node .ai/hooks/gate-core.mjs review APPROVE

# 3. Check gate status (must exit with code 0)
node .ai/hooks/gate-core.mjs check
```

**Tool-specific behavior:**
- **Google Antigravity:** Uses `PreToolUse`, `PostToolUse`, and `Stop` in `.agents/hooks.json`. Since Antigravity has no `SubagentStop` event, the Orchestrator explicitly records `APPROVE` via `node .ai/hooks/gate-core.mjs review APPROVE`.
- **GitHub Copilot:** Uses `.github/hooks/guardrails.json` (`preToolUse`, `postToolUse`) and `.github/hooks/review-gate.json` (`subagentStop`, `agentStop`). The reviewer verdict is captured automatically via `subagentStop`.
- **OpenCode:** Uses `.opencode/plugins/repo-hooks.ts`. `tool.execute.before` enforces guardrails, `tool.execute.after` runs `post-edit-check` and captures reviewer verdicts from `task` calls, and `session.idle` evaluates the stop gate for the root session.

### Maintaining Project Knowledge
- Keep **`.ai/memory/MEMORY.md`** intentionally concise (index + hard architectural facts).
- Store major architectural decisions or complex resolved bugs as separate files under **`.ai/memory/decisions/YYYY-MM-DD-short-title.md`** and link them from `MEMORY.md`.
