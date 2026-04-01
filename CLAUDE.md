# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev          # run both Vite (port 8081) and Hono API (port 8082) concurrently
pnpm dev:ui       # Vite only
pnpm dev:api      # Hono API only (requires .env)
pnpm test         # vitest run (single run)
pnpm test:watch   # vitest in watch mode
pnpm test:db      # start Docker Postgres + run migrations
pnpm tsc --noEmit # type-check
pnpm lint         # ESLint
pnpm format       # prettier --check
pnpm check        # prettier --write + eslint --fix
pnpm build        # production build
```

Database commands:

```bash
pnpm db:generate  # generate Drizzle migration after changing schema.ts
pnpm db:migrate   # run migrations against DATABASE_URL
pnpm db:studio    # open Drizzle Studio
```

Env: copy `.env.example` → `.env` and fill in `OPENROUTER_API_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DATABASE_URL`.

## Architecture

Two processes, one repo:

**Frontend** (`src/frontend/`) — Vite + React 19 + TanStack Router (file-based, auto-generates `src/frontend/routeTree.gen.ts` — do not edit) + TanStack Query + shadcn/ui (Radix, nova preset) + Tailwind v4. Entry: `src/frontend/main.tsx`. Routes live in `src/frontend/routes/`; `__root.tsx` wraps every route. Feature modules are organized under `src/frontend/features/` (e.g., `assessments/`, `settings/`, `shell/`).

**Path aliases** — both `@/*` and `#/*` resolve to `./src/frontend/*` (configured in `tsconfig.json` and `package.json#imports`). Prefer `@/` for consistency with shadcn conventions.

**Backend** (`src/server/index.ts`) — Hono on `@hono/node-server`, port 8082. Vite proxies `/api` → `http://localhost:8082`. The backend follows a layered architecture:

- `services/` — Pure business logic, no Hono Context dependency. Directly testable.
- `handlers/` — Context-aware request handlers that call services.
- `routes/` — Wiring only; registers handlers on the Hono app.
- `middleware/` — Session guard, error handler.
- `config/` — Centralized `process.env` reads (`env.ts`).

API endpoints:

- `POST /api/assess` — accepts JSON with `objectKey` (R2 path), `originalFileName`, `contentType`, `transcript`, `model`, `candidateName`. Also supports Grain JSON (`sourceType: 'grain'`) and legacy `multipart/form-data`. Responds as `text/event-stream` (SSE via `streamSSE`), emitting JSON events: `{ stage: 'extracting_audio' | 'assessing' }` then `{ stage: 'done', result: {...} }` or `{ error: '...' }`.
- `GET /api/upload-url` — returns `{ uploadUrl, objectKey }` presigned PUT URL for direct browser → R2 upload. Query params: `fileName`, `contentType`, `fileSize`.
- `GET /api/models` — returns `{ models: ModelInfo[] }` fetched from OpenRouter's API (cached 1 hour, filtered to allowed prefixes).

**Database** — PostgreSQL via Drizzle ORM. Schema in `src/server/db/schema.ts` (tables: `users`, `sessions`, `assessments`, `settings`). Repository pattern in `src/server/db/repository.ts`. Migrations live in `drizzle/`.

**Auth** — Google OAuth via `@hono/oauth-providers`. Sessions have 30-day absolute expiry.

**File storage** — Recordings are uploaded directly to **Cloudflare R2** (S3-compatible) from the browser via presigned URLs (`src/server/services/r2.ts`). The server streams from R2 to disk for ffmpeg processing, avoiding large memory buffers.

**Provider** — All models are routed through **OpenRouter** (`@openrouter/ai-sdk-provider`). Audio files are always sent as `{ type: 'file' }` content; video files are demuxed to MP3 via `ffmpeg-static` + `fluent-ffmpeg` before sending.

**Transcript import** — `.txt`, `.srt`, and `.vtt` files are accepted. SRT/VTT files are stripped of sequence numbers, timestamps, and block headers before populating the textarea. Limit: 150 lines.

## Testing

Tests use a real PostgreSQL database in Docker — no mocking. Docker must be running; the global setup (`src/server/test/global-setup.ts`) starts the container, creates a `fluency_test` database, and runs migrations automatically on first run.

Each DB test calls `cleanDb()` in `beforeEach` to truncate all tables, then seeds fixtures. Vitest runs with `singleFork: true` so all tests share one DB pool.

Test files are colocated with source files using `*.test.ts` naming.

## Adding shadcn components

```bash
pnpm dlx shadcn@latest add <component>
```
