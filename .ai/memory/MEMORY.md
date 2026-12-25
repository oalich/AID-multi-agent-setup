# Project Memory (Concise Facts, Not a Changelog)

## Build & Test

- Never run tests with `--watch` (blocks agent terminals).
- After changes to `openapi.yaml`, `npm run generate` must be run.

## Known Pitfalls

- Do not reformat `src/legacy/parser.ts` (golden-master tests will break).
- For architectural decision details, see `.ai/memory/decisions/`.
