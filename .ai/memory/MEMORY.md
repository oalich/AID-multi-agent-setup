# Project Memory (Kurzfakten, kein Changelog)

## Build & Test

- Tests niemals mit `--watch` ausführen (blockiert Agent-Terminals).
- Nach Änderungen an `openapi.yaml` muss `npm run generate` laufen.

## Bekannte Stolperfallen

- `src/legacy/parser.ts` darf nicht umformatiert werden (Golden-Master-Tests brechen).
- Details zu Architekturentscheidungen: siehe `.ai/memory/decisions/`.
