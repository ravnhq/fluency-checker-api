# Server Layered Architecture — Shaping Notes

## Scope

Reorganize the codebase under a unified `src/` root with two sub-trees (`src/frontend/` and `src/server/`), and introduce proper layering in the backend for testability.

## Decisions

- Keep `server/` code in `src/server/` (not a flat rename — enables clear src/frontend vs src/server split)
- Frontend files moved from `src/` → `src/frontend/`
- Structure only — no tests written, but the new architecture enables easy unit testing of services and handlers
- `lib/sse.ts` and `lib/validation.ts` kept in `lib/` as low-level utilities
- `getGrainToken` returns `string | null` (handlers throw 400 on null — cleaner than HTTPException in services)
- All `process.env` reads centralized in `config/env.ts` (except `db/index.ts` which is unchanged)

## Context

- **Visuals:** None
- **References:** Existing server/routes/\*.ts files
- **Product alignment:** N/A

## Standards Applied

- Clean separation: services/ = no Hono Context, handlers/ = Context-aware, routes/ = wiring only
