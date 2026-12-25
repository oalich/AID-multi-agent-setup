# Playbook: Feature- und Fix-Loop

Zustandsautomat für die strukturierte Umsetzung von Features, Refactorings und nicht-trivialen Bugfixes.

```text
[Phase 1: Analyse & Plan] -> [Phase 2: Implementierung] -> [Phase 3: Review] -> [Phase 4: Abschluss]
          ^                            ^                         |
          |                            +---- (REVISE_CODE) ------+
          +----------------- (REPLAN_ARCHITECTURE) --------------+
```

> **Harte Grenzen (siehe `AGENTS.md`):** Maximal **3** Review-Iterationen (`REVISE_CODE`) und maximal **1** Architektur-Eskalation (`REPLAN_ARCHITECTURE`). Bei Erreichen eines Limits Loop stoppen und dem Nutzer eine strukturierte Zusammenfassung der offenen Konflikte liefern.

## Phase 1: Analyse & Planung (Parallelität nutzen)

1. Starte bei unklarer Codebasis den `researcher`-Subagenten (Read-Only) zum Auffinden betroffener Module, Tests und Konventionen sowie zur Auswertung von `.ai/memory/MEMORY.md`.
   - Sind mehrere unabhängige Bereiche betroffen (z. B. Backend + Frontend), starte mehrere `researcher`-Subagenten **parallel**.
2. Übergib die Ergebnisse an den `planner`-Subagenten.
   - **Output-Vertrag:** Ein konkreter Umsetzungsplan mit **disjunkten Dateigrenzen** (falls Teilaufgaben parallel implementiert werden sollen), Teststrategie und Akzeptanzkriterien.
   - **Nutzer-Gate:** Bei größeren Änderungen, Architektur-Trade-offs oder offenen Fragen den Plan vor Phase 2 vom Nutzer freigeben lassen.

## Phase 2: Implementierung

3. Delegiere die Umsetzung an den `developer`-Subagenten.
   - **Parallele Implementierung** ist nur erlaubt, wenn der Plan klar getrennte Dateigruppen ohne gemeinsame Dateien ausweist (oder isolierte Git Worktrees genutzt werden).
   - Der `developer` muss relevante Build-, Lint- und Test-Checks ausführen und das Ergebnis mitliefern.

## Phase 3: Unabhängiges Review (Pflicht-Gate)

4. Delegiere den erzeugten Diff + die Akzeptanzkriterien aus dem Plan an den `reviewer`-Subagenten (frischer Kontext, Read-Only).
5. Der `reviewer` **MUSS** seine Antwort mit exakt einem der folgenden Status in der ersten Zeile beginnen:
   - `VERDICT: APPROVE` -> Weiter zu Phase 4.
   - `VERDICT: REVISE_CODE` -> Enthält konkrete Datei/Zeile + Fix-Anforderung. Orchestrator ruft `developer` erneut mit den blockierenden Befunden auf (Iterationszähler +1).
   - `VERDICT: REPLAN_ARCHITECTURE` -> Der Plan selbst hat einen Designfehler oder bricht Invarianten. Orchestrator ruft `planner` erneut mit dem Review-Befund auf (Eskalationszähler +1), danach zurück zu Phase 2.
   - **Optionale Hinweise (Non-Blocking)** lösen **niemals** eine neue Iteration aus; relevante Punkte werden in Phase 4 (Schritt 7) an den Nutzer weitergereicht.

## Phase 4: Abschluss

6. Prüfe, ob eine neue, dauerhaft relevante Projekterkenntnis oder Architekturentscheidung entstanden ist. Falls ja, dokumentiere sie bei Bedarf in `.ai/memory/decisions/` und ergänze 1–3 Stichpunkte bzw. den Link in `.ai/memory/MEMORY.md`.
7. Liefere dem Nutzer eine strukturierte Abschlussmeldung mit den geänderten Dateien, den ausgeführten Checks/Testergebnissen sowie ggf. relevanten optionalen Hinweisen aus dem Review oder offenen Punkten.
