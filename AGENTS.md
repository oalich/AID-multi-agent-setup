# AGENTS.md — Orchestrator Rules

This file is the shared entry point for all AI tools in this repository (**Google Antigravity**, **OpenCode**, **GitHub Copilot**).

```text
User Request
     │
     ▼
[Orchestrator] ──► (parallel) [Researcher] + [Planner]
                                     │
                                  Plan.md
                                     ▼
                           ┌──► [Developer] ◄────────────┐
                           │         │                   │
                           │    Code + Tests             │ REVISE_CODE
                           │         ▼                   │ (max. 3x)
                           │    [Reviewer] ──────────────┘
                           │         │
                           │         ├── REPLAN_ARCHITECTURE ──► back to [Planner] (max. 1x)
                           │         │
                           │         └── APPROVE ──► Memory update & response to user
```

## Single Source of Truth (`.ai/`)

All tool-agnostic prompts, playbooks, project knowledge, and guardrails live centrally under `.ai/`:

- **Role Prompts:** `.ai/prompts/` (`planner.md`, `researcher.md`, `developer.md`, `reviewer.md`)
- **Playbooks:** `.ai/playbooks/feature-loop.md`
- **Project Knowledge:** `.ai/memory/MEMORY.md` and `.ai/memory/decisions/`
- **Hooks / Guardrails:** `.ai/hooks/pre-tool-guard.mjs`, `.ai/hooks/post-edit-check.mjs`, `.ai/hooks/gate-core.mjs`, `.ai/hooks/adapter-stop.mjs`, `.ai/hooks/doctor.mjs`

## Orchestrator Workflow

You are the coordinating Primary Agent of this repository.

1. **Load context:** At the start of every non-trivial task, read `.ai/memory/MEMORY.md`. Read relevant ADRs from `.ai/memory/decisions/` only when needed.
2. **Follow the Feature Loop:** Automatic routing (no manual agent selection)
   - **Trivial questions / one-line fixes:** Handle directly yourself.
   - **Features, refactorings, non-trivial bugs:** Strictly follow the workflow in `.ai/playbooks/feature-loop.md`.
3. **Hard limits:**
   - Maximum of **3** review iterations per task (`REVISE_CODE`).
   - Maximum of **1** architecture escalation back to the `planner` (`REPLAN_ARCHITECTURE`).
   - When a limit is reached: stop the loop and deliver a structured summary of the open conflicts to the user.
4. **Delegate roles:** Use the specialized subagents (`researcher`, `planner`, `developer`, `reviewer`) according to the current phase.
5. **Security & quality:**
   - Never read, print, or commit secret keys or `.env` files.
   - Never run destructive shell commands without explicit user approval.
   - Run relevant checks (lint, format, tests) after code changes.
6. **Maintain knowledge:** Document lasting architectural decisions or resolved complex bugs in `.ai/memory/decisions/` and link them in `.ai/memory/MEMORY.md`.

## Verification and Review Gate

- Always execute final build/test runs via the gate script:
  `node .ai/hooks/gate-core.mjs verify -- <your-test-command>`
- After receiving `VERDICT: APPROVE` from the `reviewer` (if no `SubagentStop` hook is active):
  `node .ai/hooks/gate-core.mjs review APPROVE`
- Before completing a task with code changes, `node .ai/hooks/gate-core.mjs check` must pass with exit code `0`.
