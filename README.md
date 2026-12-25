# Multi-Tool AI Agent Setup (Antigravity, OpenCode, GitHub Copilot)

Dieses Repository stellt ein wiederverwendbares, **tool-agnostisches Multi-Agent-Setup** für KI-gestützte Softwareentwicklung bereit. Alle Rollen-Prompts, Playbooks, Projektwissen und Sicherheits-/Qualitäts-Hooks liegen an einer zentralen Stelle (`.ai/`) und werden über schlanke Adapter von **Google Antigravity**, **OpenCode** und **GitHub Copilot** gemeinsam genutzt.

## Inhaltsverzeichnis

- [1. Was dieses Repository löst](#1-was-dieses-repository-löst)
  - [Single Source of Truth (`.ai/`)](#single-source-of-truth-ai)
  - [Rollenmodell & Feature-Loop](#rollenmodell--feature-loop)
  - [Guardrails & Hard-Gates](#guardrails--hard-gates)
- [2. Installation & Setup](#2-installation--setup)
  - [Voraussetzungen](#voraussetzungen)
  - [Verzeichnisstruktur (aktueller Stand)](#verzeichnisstruktur-aktueller-stand)
  - [Rollout in dein Ziel-Repository](#rollout-in-dein-ziel-repository)
  - [5-Minuten-Smoke-Test (lokal im Terminal)](#5-minuten-smoke-test-lokal-im-terminal)
- [3. Korrekte Nutzung im Alltag](#3-korrekte-nutzung-im-alltag)
  - [Automatisches Routing](#automatisches-routing)
  - [Verifikations- & Review-Gate korrekt bedienen](#verifikations---review-gate-korrekt-bedienen)
  - [Projektwissen nachhaltig pflegen](#projektwissen-nachhaltig-pflegen)

---

## 1. Was dieses Repository löst

### Single Source of Truth (`.ai/`)
Statt Prompts, Regeln und Guardrails für jedes KI-Tool getrennt zu pflegen, trennt dieses Setup strikt zwischen:
- **Gemeinsamem Kern (`AGENTS.md` + `.ai/`):** Orchestrator-Regeln, Rollen-Prompts, Feature-Loop-Playbook, Projekt-Memory und plattformunabhängige Node.js-Hooks.
- **Tool-Adaptern (`.agents/`, `.opencode/`, `.github/`):** Minimale Wrapper, die nur das jeweilige Konfigurationsformat bedienen und direkt auf `.ai/` verweisen.

### Rollenmodell & Feature-Loop
Ein koordinierender **Orchestrator** (Primary Agent) delegiert nicht-triviale Aufgaben an vier spezialisierte Subagents:

| Rolle | Modus | Aufgabe |
| :--- | :--- | :--- |
| **`researcher`** | Read-Only | Analysiert Codebasis, Verträge, Tests und `.ai/memory/MEMORY.md`; liefert verifizierte Fakten (`Datei:Zeile`) und markiert Unbekanntes als `UNVERIFIED`. |
| **`planner`** | Kein Code | Erstellt einen Ausführungsplan mit **disjunkten Arbeitspaketen (`WP-x`)**, Akzeptanzkriterien und Verifikationsbefehlen (`READY_FOR_DEV` / `NEEDS_RESEARCH`). |
| **`developer`** | Scoped Write | Setzt exakt sein zugewiesenes Arbeitspaket minimal-invasiv um, ergänzt Tests und führt die Verifikationsbefehle ehrlich aus (`READY_FOR_REVIEW` / `BLOCKED`). |
| **`reviewer`** | Read-Only | Prüft den echten `git diff` unabhängig gegen Plan & Akzeptanzkriterien und liefert in Zeile 1 ein verbindliches Verdict (`APPROVE`, `REVISE_CODE`, `REPLAN_ARCHITECTURE`). |

```text
User-Auftrag
     │
     ▼
[Orchestrator] ──► [researcher] (bei Bedarf parallel) ──► [planner]
                                                              │
                                                            Plan
                                                              ▼
                           ┌──► [developer] ◄─────────────────┐
                           │         │                        │
                           │    Code + Tests             REVISE_CODE
                           │         ▼                     (max. 3x)
                           │    [reviewer] ───────────────────┘
                           │         │
                           │         ├── REPLAN_ARCHITECTURE ──► zurück an [planner] (max. 1x)
                           │         │
                           │         └── APPROVE ──► Memory-Update & Antwort an User
```

### Guardrails & Hard-Gates
- **Pre-Tool-Guard (`.ai/hooks/pre-tool-guard.mjs`):** Blockiert `.env`-Zugriffe (Dateipfade und Shell-Befehle, erlaubt `.env.example`/`.sample`/`.template`), destruktive Befehle (`rm -rf`, `Remove-Item -Recurse/-Force`, `git push --force`, `git reset --hard`, `git clean -f`, `mkfs`, `dd if=`, `DROP TABLE|DATABASE`) sowie `git commit` ohne bestandenes Verifikations- und Review-Gate.
- **Post-Edit-Check (`.ai/hooks/post-edit-check.mjs`):** Führt nach Dateibearbeitungen schnelle Basischecks aus (Git-Konfliktmarker, JSON-Syntax, YAML-Tabs, `node --check` für `.mjs`/`.cjs` sowie optional lokales Biome/ESLint ohne `npx`).
- **Review- & Verifikations-Gate (`.ai/hooks/gate-core.mjs`):** Bindet den Status von Tests (`PASS`) und Review (`APPROVE`) kryptografisch an den aktuellen `git diff`-Hash. Nach jeder weiteren Code-Änderung ist das Gate automatisch wieder offen, bis Tests und Review erneut bestanden sind.

---

## 2. Installation & Setup

### Voraussetzungen
- **Node.js** (ESM-fähig, ab v18+)
- **Git** (für Diff-Hashing in `gate-core.mjs`)
- Mindestens eines der unterstützten Tools: **Google Antigravity**, **OpenCode** oder **GitHub Copilot**

### Verzeichnisstruktur (aktueller Stand)

```text
repo-root/
├── AGENTS.md                           # Gemeinsamer Einstiegspunkt & Orchestrator-Regeln für alle 3 Tools
├── .gitignore                          # Ignoriert u. a. den lokalen Hook-Laufzeitstatus (.ai/.state/)
├── README.md                           # Hauptdokumentation (Überblick, Setup, Nutzung)
├── Tutorial.md                         # Praxis-Tutorial & Setup-Verprobung (Spring-Boot-Simulation)
├── SETUP_README.md                     # Kompakte Rollout- und Smoke-Test-Checkliste
├── pre-tool-guard.test.ps1             # Kleines PowerShell-Testskript für pre-tool-guard.mjs
│
├── .ai/                                # Tool-agnostischer Kern (Single Source of Truth)
│   ├── prompts/                        # Gemeinsame Rollen-Prompts (von allen Adaptern referenziert)
│   │   ├── planner.md                  # Software-Architekt & Ausführungsplaner (WP-x, disjunkte Dateigrenzen)
│   │   ├── researcher.md               # Read-Only Codebase- & Vertragsanalyst
│   │   ├── developer.md                # Scoped Implementation Engineer
│   │   └── reviewer.md                 # Unabhängiger Read-Only Reviewer mit festem VERDICT-Vertrag
│   ├── playbooks/                      # Ablaufpläne (State-Machines in Markdown)
│   │   └── feature-loop.md             # 4-Phasen-Loop inkl. Parallelitäts-, Eskalations- & Non-Blocking-Regeln
│   ├── memory/                         # Persistentes Projektwissen
│   │   ├── MEMORY.md                   # Kurzer Index + harte Architektur-Fakten
│   │   └── decisions/                  # ADRs & gelöste komplexe Bugs (nur bei Bedarf lesen)
│   │       └── .gitkeep
│   ├── hooks/                          # Plattformunabhängige Hook- & Gate-Logik (Node.js ESM)
│   │   ├── doctor.mjs                  # Preflight-Check (Node, Git, .gitignore, Hooks, JSONs, .env-Hygiene)
│   │   ├── pre-tool-guard.mjs          # Blockiert .env-Zugriffe, gefährliche Befehle & ungeprüfte git commits
│   │   ├── post-edit-check.mjs         # Schnelle Syntax-, Konfliktmarker- und optionale lokale Lint-Checks
│   │   ├── gate-core.mjs               # Diff-Hash-basiertes Verifikations- & Review-Gate (verify/review/check)
│   │   └── adapter-stop.mjs            # CLI-Adapter für Stop- und SubagentStop-Hooks (Antigravity & Copilot)
│   └── .state/                         # (gitignored) Laufzeitstatus (gate-state.json, hook-probe.log)
│
├── .agents/                            # ADAPTER 1: Google Antigravity
│   ├── agents/                         # Subagent-Wrapper (mainAgent: false, subagent: true)
│   │   ├── planner.md
│   │   ├── researcher.md
│   │   ├── developer.md
│   │   └── reviewer.md
│   └── hooks.json                      # PreToolUse (guardrails), PostToolUse (post-edit), Stop (review-gate)
│
├── .opencode/                          # ADAPTER 2: OpenCode
│   ├── agents/                         # Subagent-Wrapper (mode: subagent)
│   │   ├── planner.md
│   │   ├── researcher.md
│   │   ├── developer.md
│   │   └── reviewer.md
│   ├── plugins/
│   │   └── repo-hooks.ts               # OpenCode-Plugin: tool.execute.before/after + session.idle Review-Gate
│   └── tsconfig.json                   # Minimale TS-Konfig (allowJs, noEmit) für fehlerfreie IDE-Prüfung
│
└── .github/                            # ADAPTER 3: GitHub Copilot
    ├── agents/                         # Custom-Agent-Wrapper (*.agent.md, user-invocable: false)
    │   ├── planner.agent.md
    │   ├── researcher.agent.md
    │   ├── developer.agent.md
    │   └── reviewer.agent.md
    └── hooks/
        ├── guardrails.json             # Laufzeit-Sicherheit: preToolUse + postToolUse
        └── review-gate.json            # Abschluss-Gate: subagentStop + agentStop
```

### Rollout in dein Ziel-Repository
1. **Dateien übernehmen:** Kopiere `AGENTS.md`, `.ai/`, `.agents/`, `.opencode/` und `.github/` in das Root-Verzeichnis deines Ziel-Repositories.
2. **`.gitignore` ergänzen:** Stelle sicher, dass `.ai/.state/` in deiner `.gitignore` steht, damit Laufzeitstatus und Probe-Logs nicht eingecheckt werden.
3. **Projekt-Befehle eintragen:** Ergänze in `AGENTS.md` (oder im Projekt-Memory) deine konkreten Build-, Test- und Lint-Befehle **ohne `--watch`**.
4. **Projektwissen anlegen:** Notiere in `.ai/memory/MEMORY.md` 3–5 harte Architektur-Fakten und typische Stolperfallen deines Repositories.

### 5-Minuten-Smoke-Test (lokal im Terminal)

#### 0. Preflight-Check (`doctor.mjs`)
```powershell
node -v && git --version && node .ai/hooks/doctor.mjs
```
Alle Checks müssen mit `[PASS]` und Exit-Code `0` abschließen.

#### A. Pre-Tool-Guard testen (PowerShell)
```powershell
'{"tool_name":"bash","tool_input":{"command":"git push --force"}}' | node .ai/hooks/pre-tool-guard.mjs copilot
'{"toolCall":{"name":"read_file","args":{"Path":".env.local"}}}' | node .ai/hooks/pre-tool-guard.mjs antigravity
```
Beide Aufrufe müssen ein `deny`-JSON ausgeben (`permissionDecision: "deny"` für Copilot, `decision: "deny"` für Antigravity).

#### B. Gate-Core testen
```powershell
node .ai/hooks/gate-core.mjs check
node .ai/hooks/gate-core.mjs verify -- node -e "console.log('ok')"
node .ai/hooks/gate-core.mjs review APPROVE
node .ai/hooks/gate-core.mjs check
```
Der abschließende `check` muss mit Exit-Code `0` bestehen.

#### C. Reale Tool-Payloads verifizieren (`GATE_PROBE=1`)
Da Event-Namen und `stdin`/`stdout`-Schemas je nach Version von Antigravity, Copilot und OpenCode leicht variieren können:
1. Starte dein Coding-Tool einmalig mit gesetzter Umgebungsvariable `GATE_PROBE=1`.
2. Führe einen harmlosen Tool-Aufruf / Mini-Task aus.
3. Prüfe `.ai/.state/hook-probe.log` und gleiche bei Bedarf die Feldnamen in `.ai/hooks/pre-tool-guard.mjs` (`extractToolFields`), `.ai/hooks/post-edit-check.mjs` (`extractEditFields`) sowie `.ai/hooks/adapter-stop.mjs` ab.
4. Deaktiviere `GATE_PROBE` danach wieder.

---

## 3. Korrekte Nutzung im Alltag

### Automatisches Routing
Du musst im Alltag keine Subagents manuell auswählen — stelle deine Aufgabe einfach wie gewohnt an den Primary Agent (Orchestrator):
- **Triviale Fragen / Einzeiler-Fixes:** Erledigt der Orchestrator direkt selbst.
- **Features, Refactorings, nicht-triviale Bugs:** Der Orchestrator folgt automatisch dem Ablauf in `.ai/playbooks/feature-loop.md`:
  1. **Phase 1 (Analyse & Planung):** `researcher` (bei unabhängigen Bereichen parallel) → `planner` erstellt Arbeitspakete (`WP-x`) mit disjunkten Dateigrenzen. Bei größeren Änderungen oder Trade-offs wartet das Nutzer-Gate auf deine Freigabe.
  2. **Phase 2 (Implementierung):** `developer` setzt das Arbeitspaket streng innerhalb seines Write-Scopes um. Parallele `developer`-Läufe erfolgen nur bei disjunkten Dateigruppen oder isolierten Git Worktrees.
  3. **Phase 3 (Unabhängiges Review):** `reviewer` prüft den echten Diff im frischen Read-Only-Kontext:
     - `VERDICT: APPROVE` → weiter zu Phase 4.
     - `VERDICT: REVISE_CODE` → blockierende Befunde gehen zurück an `developer` (max. **3** Iterationen).
     - `VERDICT: REPLAN_ARCHITECTURE` → Architektur-Konflikt geht zurück an `planner` (max. **1** Eskalation).
     - *Optionale Hinweise (Non-Blocking)* lösen niemals eine neue Iteration aus, sondern erscheinen bei Bedarf in der Abschlussmeldung.
  4. **Phase 4 (Abschluss):** Dauerhaft relevante Erkenntnisse werden in `.ai/memory/MEMORY.md` (und ggf. `.ai/memory/decisions/`) ergänzt; du erhältst eine strukturierte Zusammenfassung inkl. Checks und offener Punkte.

### Verifikations- & Review-Gate korrekt bedienen
Bei Aufgaben mit Code-Änderungen sorgt das Gate dafür, dass kein ungeprüfter Stand abgeschlossen oder committed wird:

```bash
# 1. Abschließende Tests über das Gate ausführen (speichert PASS + aktuellen Diff-Hash)
node .ai/hooks/gate-core.mjs verify -- <dein-test-befehl>

# 2. Review-Status speichern (nur nötig, falls kein automatischer Subagent-Hook aktiv ist)
node .ai/hooks/gate-core.mjs review APPROVE

# 3. Gate-Status prüfen (muss Exit-Code 0 liefern)
node .ai/hooks/gate-core.mjs check
```

**Besonderheiten je Tool:**
- **Google Antigravity:** Nutzt `PreToolUse`, `PostToolUse` und `Stop` in `.agents/hooks.json`. Da Antigravity kein `SubagentStop`-Event besitzt, protokolliert der Orchestrator das `APPROVE` des Reviewers explizit per `node .ai/hooks/gate-core.mjs review APPROVE`.
- **GitHub Copilot:** Nutzt `.github/hooks/guardrails.json` (`preToolUse`, `postToolUse`) und `.github/hooks/review-gate.json` (`subagentStop`, `agentStop`). Das Reviewer-Verdict wird über `subagentStop` automatisch erfasst.
- **OpenCode:** Nutzt das Plugin `.opencode/plugins/repo-hooks.ts`. `tool.execute.before` prüft Guardrails, `tool.execute.after` führt `post-edit-check` aus und liest Reviewer-Verdicts aus `task`-Aufrufen, und `session.idle` prüft das Abschluss-Gate für die Haupt-Session.

### Projektwissen nachhaltig pflegen
- **`.ai/memory/MEMORY.md`** bewusst kurz halten (Index + harte Architektur-Fakten).
- Größere Architekturentscheidungen oder komplexe gelöste Bugs als eigene Datei unter **`.ai/memory/decisions/YYYY-MM-DD-kurztitel.md`** ablegen und in `MEMORY.md` verlinken.
