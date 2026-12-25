# Playbook: Feature & Fix Loop

State machine for structured delivery of features, refactorings, and non-trivial bug fixes.

```text
[Phase 1: Analysis & Plan] -> [Phase 2: Implementation] -> [Phase 3: Review] -> [Phase 4: Completion]
          ^                            ^                         |
          |                            +---- (REVISE_CODE) ------+
          +----------------- (REPLAN_ARCHITECTURE) --------------+
```

> **Hard Limits (see `AGENTS.md`):** Maximum of **3** review iterations (`REVISE_CODE`) and maximum of **1** architecture escalation (`REPLAN_ARCHITECTURE`). When a limit is reached, stop the loop and deliver a structured summary of open conflicts to the user.

## Phase 1: Analysis & Planning (Use Parallelism)

1. When the codebase is unclear, launch the `researcher` subagent (Read-Only) to locate affected modules, tests, and conventions and review `.ai/memory/MEMORY.md`.
   - If multiple independent areas are affected (e.g., backend + frontend), launch multiple `researcher` subagents **in parallel**.
2. Hand the findings over to the `planner` subagent.
   - **Output Contract:** A concrete execution plan with **disjoint file boundaries** (if subtasks are to be implemented in parallel), test strategy, and acceptance criteria.
   - **User Gate:** For larger changes, architectural trade-offs, or open questions, get user approval for the plan before Phase 2.

## Phase 2: Implementation

3. Delegate implementation to the `developer` subagent.
   - **Parallel implementation** is only permitted when the plan specifies disjoint file groups with zero overlap (or isolated Git worktrees are used).
   - The `developer` must execute relevant build, lint, and test checks and include the results.

## Phase 3: Independent Review (Mandatory Gate)

4. Delegate the generated diff + acceptance criteria from the plan to the `reviewer` subagent (fresh context, Read-Only).
5. The `reviewer` **MUST** start its response on line 1 with exact one of the following statuses:
   - `VERDICT: APPROVE` -> Proceed to Phase 4.
   - `VERDICT: REVISE_CODE` -> Includes concrete file/line + fix requirement. Orchestrator invokes `developer` again with the blocking findings (iteration counter +1).
   - `VERDICT: REPLAN_ARCHITECTURE` -> The plan itself has a design flaw or breaks invariants. Orchestrator invokes `planner` again with the review finding (escalation counter +1), then returns to Phase 2.
   - **Optional notes (Non-Blocking)** **never** trigger a new iteration; relevant points are passed to the user in Phase 4 (Step 7).

## Phase 4: Completion

6. Check whether a new, lasting project insight or architectural decision emerged. If so, document it in `.ai/memory/decisions/` when appropriate and add 1–3 bullet points or a link in `.ai/memory/MEMORY.md`.
7. Deliver a structured closing summary to the user including changed files, executed checks/test results, and any relevant optional review notes or open items.
