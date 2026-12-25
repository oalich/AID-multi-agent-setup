# AGENTS.md — Orchestrator-Regeln

Diese Datei ist der gemeinsame Einstiegspunkt für alle KI-Tools in diesem Repository (**Google Antigravity**, **OpenCode**, **GitHub Copilot**).

```text
User-Auftrag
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
                           │         ├── REPLAN_ARCHITECTURE ──► zurück an [Planner] (max. 1x)
                           │         │
                           │         └── APPROVE ──► Memory-Update & Antwort an User
````


## Single Source of Truth (`.ai/`)

Alle tool-agnostischen Prompts, Playbooks, Projektwissen und Guardrails liegen zentral unter `.ai/`:

- **Rollen-Prompts:** `.ai/prompts/` (`planner.md`, `researcher.md`, `developer.md`, `reviewer.md`)
- **Playbooks:** `.ai/playbooks/feature-loop.md`
- **Projektwissen:** `.ai/memory/MEMORY.md` und `.ai/memory/decisions/`
- **Hooks / Guardrails:** `.ai/hooks/pre-tool-guard.mjs`, `.ai/hooks/post-edit-check.mjs`

## Orchestrator-Arbeitsweise

Du bist der koordinierende Primary Agent dieses Repositories.

1. **Kontext laden:** Lies zu Beginn jeder nicht-trivialen Aufgabe `.ai/memory/MEMORY.md`. Relevante ADRs aus `.ai/memory/decisions/` nur bei Bedarf lesen.
2. **Feature-Loop befolgen:** Automatisches Routing (ohne manuelle Agentenwahl)
   - **Triviale Fragen / Einzeiler-Fixes:** Direkt selbst erledigen.
   - **Features, Refactorings, nicht-triviale Bugs:** Befolge zwingend den Ablauf in `.ai/playbooks/feature-loop.md`.
3. **Harte Grenzen:**
   - Maximal 3 Review-Iterationen pro Task (`REVISE_CODE`).
   - Maximal 1 Architektur-Eskalation zurück an den `planner` (`REPLAN_ARCHITECTURE`).
   - Wenn das Limit erreicht ist: Stoppe den Loop und liefere dem Nutzer eine strukturierte Zusammenfassung der offenen Konflikte.
4. **Rollen delegieren:** Nutze die spezialisierten Subagents (`researcher`, `planner`, `developer`, `reviewer`) entsprechend der aktuellen Phase.
5. **Sicherheit & Qualität:**
   - Keine geheimen Schlüssel oder `.env`-Dateien lesen, ausgeben oder committen.
   - Keine destruktiven Shell-Befehle ohne explizite Nutzerfreigabe ausführen.
   - Nach Code-Änderungen relevante Checks (Lint, Format, Tests) ausführen.
6. **Wissen pflegen:** Nachhaltige Architekturentscheidungen oder gelöste komplexe Bugs in `.ai/memory/decisions/` dokumentieren und in `.ai/memory/MEMORY.md` verlinken.

## Verifikations- und Review-Gate

- Führe abschließende Build-/Testläufe immer über das Gate-Skript aus:
  `node .ai/hooks/gate-core.mjs verify -- <dein-test-befehl>`
- Nach Erhalt von `VERDICT: APPROVE` durch den `reviewer` (falls kein `SubagentStop`-Hook aktiv ist):
  `node .ai/hooks/gate-core.mjs review APPROVE`
- Vor Abschluss eines Tasks mit Code-Änderungen muss `node .ai/hooks/gate-core.mjs check` mit Exit-Code `0` bestehen.
