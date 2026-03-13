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

Env: copy `.env.example` → `.env` and fill in `OPENAI_API_KEY` and/or `GOOGLE_GENERATIVE_AI_API_KEY`.

## Architecture

Two processes, one repo:

**Frontend** (`src/`) — Vite + React 19 + TanStack Router (file-based, auto-generates `src/routeTree.gen.ts` — do not edit) + TanStack Query + shadcn/ui (Radix, nova preset) + Tailwind v4. Entry: `src/main.tsx`. All routes live in `src/routes/`; `__root.tsx` wraps every route with devtools.

**Path aliases** — both `@/*` and `#/*` resolve to `./src/*` (configured in `tsconfig.json` and `package.json#imports`). Prefer `@/` for consistency with shadcn conventions.

**Backend** (`server/index.ts`) — Hono on `@hono/node-server`, port 8082. Vite proxies `/api` → `http://localhost:8082`. One endpoint:
- `POST /api/assess` — accepts `multipart/form-data` (`file`, `transcript`, `provider`, `model`, `candidateName`). Responds as `text/event-stream` (SSE via `streamSSE`), emitting JSON events: `{ stage: 'extracting_audio' | 'assessing' }` then `{ stage: 'done', result: {...} }` or `{ error: '...' }`.

**Provider split:**
- `google` — sends audio bytes directly to Gemini (`nativeAudio: true`). Video files are demuxed to MP3 via `ffmpeg-static` + `fluent-ffmpeg` before sending.
- `openai` — transcript-only; audio file is not sent to the model. Assessment uses the pasted/imported transcript text.

**Model config** — `src/lib/model-config.ts` is the shared catalog (used by both frontend and server types). Selected config is persisted to `localStorage` key `el-model-config` via `src/hooks/useModelConfig.ts`.

**Transcript import** — `.txt`, `.srt`, and `.vtt` files are accepted. SRT/VTT files are stripped of sequence numbers, timestamps, and block headers before populating the textarea. Limit: 150 lines.

## Adding shadcn components

```bash
pnpm dlx shadcn@latest add <component>
```
