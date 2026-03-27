# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev          # run both Vite (port 8081) and Hono API (port 8082) concurrently
pnpm dev:ui       # Vite only
pnpm dev:api      # Hono API only (requires .env)
pnpm test         # vitest run (single run)
pnpm tsc --noEmit # type-check
pnpm lint         # ESLint
pnpm format       # prettier --check
pnpm check        # prettier --write + eslint --fix
pnpm build        # production build
```

Env: copy `.env.example` → `.env` and fill in `OPENROUTER_API_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.

## Architecture

Two processes, one repo:

**Frontend** (`src/`) — Vite + React 19 + TanStack Router (file-based, auto-generates `src/routeTree.gen.ts` — do not edit) + TanStack Query + shadcn/ui (Radix, nova preset) + Tailwind v4. Entry: `src/main.tsx`. All routes live in `src/routes/`; `__root.tsx` wraps every route with devtools.

**Path aliases** — both `@/*` and `#/*` resolve to `./src/*` (configured in `tsconfig.json` and `package.json#imports`). Prefer `@/` for consistency with shadcn conventions.

**Backend** (`server/index.ts`) — Hono on `@hono/node-server`, port 8082. Vite proxies `/api` → `http://localhost:8082`. Endpoints:

- `POST /api/assess` — accepts JSON with `objectKey` (R2 path), `originalFileName`, `contentType`, `transcript`, `model`, `candidateName`. Also supports Grain JSON (`sourceType: 'grain'`) and legacy `multipart/form-data`. Responds as `text/event-stream` (SSE via `streamSSE`), emitting JSON events: `{ stage: 'extracting_audio' | 'assessing' }` then `{ stage: 'done', result: {...} }` or `{ error: '...' }`.
- `GET /api/upload-url` — returns `{ uploadUrl, objectKey }` presigned PUT URL for direct browser → R2 upload. Query params: `fileName`, `contentType`, `fileSize`.
- `GET /api/models` — returns `{ models: ModelInfo[] }` fetched from OpenRouter's API (cached 1 hour, filtered to allowed prefixes).

**File storage** — Recordings are uploaded directly to **Cloudflare R2** (S3-compatible) from the browser via presigned URLs (`server/lib/r2.ts`). The server streams from R2 to disk for ffmpeg processing, avoiding large memory buffers. Grain recordings are also uploaded to R2 after download.

**Provider** — All models are routed through **OpenRouter** (`@openrouter/ai-sdk-provider`). Audio files are always sent as `{ type: 'file' }` content; video files are demuxed to MP3 via `ffmpeg-static` + `fluent-ffmpeg` before sending.

**Model config** — `src/lib/model-config.ts` defines shared types. The available model list is fetched dynamically from `/api/models`. Selected model is persisted to `localStorage` key `el-model-config` via `src/hooks/useModelConfig.ts`.

**Transcript import** — `.txt`, `.srt`, and `.vtt` files are accepted. SRT/VTT files are stripped of sequence numbers, timestamps, and block headers before populating the textarea. Limit: 150 lines.

## Adding shadcn components

```bash
pnpm dlx shadcn@latest add <component>
```
