# Development Guide

## Prerequisites

- Node.js ≥ 20
- pnpm ≥ 10
- Docker (for the test database)
- A `.env` file (copy from `.env.example`)

## Required environment variables

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection string |
| `GOOGLE_CLIENT_ID` | Google OAuth app client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth app client secret |
| `OPENROUTER_API_KEY` | OpenRouter API key |
| `R2_ACCOUNT_ID` | Cloudflare account ID |
| `R2_BUCKET` | R2 bucket name |
| `R2_ACCESS_KEY_ID` | R2 access key |
| `R2_SECRET_ACCESS_KEY` | R2 secret key |
| `CORS_ORIGIN` | Allowed origin (default: `http://localhost:8081`) |
| `PORT` | API port (default: `8082`) |

## Smoke tests

Before starting development after a credentials change, verify connectivity:

```bash
# Test OpenRouter
pnpm exec tsx --env-file=.env scripts/test-openrouter.ts
pnpm exec tsx --env-file=.env scripts/test-openrouter.ts google/gemini-2.5-flash

# Test R2
pnpm exec tsx --env-file=.env scripts/test-r2.ts
```

Both scripts print a clear `✓` or `✗` with the full error body if something is wrong.

## Local development

```bash
pnpm install

# Start Docker Postgres and run migrations
pnpm test:db

# Start both processes (Vite on 8081, Hono on 8082)
pnpm dev
```

Vite proxies all `/api/*` requests to port 8082, so the frontend always talks to `http://localhost:8081/api/…` and the proxy handles routing.

## Process overview

```mermaid
graph LR
    subgraph "pnpm dev (concurrently)"
        V[Vite dev server\nport 8081\nHMR + React]
        H[tsx src/server/index.ts\nport 8082\nHono API]
    end
    Browser -->|8081| V
    V -->|proxy /api/*| H
    H --> DB[(Postgres\nDocker)]
    H --> R2[Cloudflare R2]
    H --> OR[OpenRouter]
```

## Scripts

| Script | What it does |
|--------|-------------|
| `pnpm dev` | Vite + Hono concurrently |
| `pnpm dev:ui` | Vite only |
| `pnpm dev:api` | Hono only (requires `.env`) |
| `pnpm build` | Vite production build → `dist/` |
| `pnpm start` | Run production server (serves `dist/` + API) |
| `pnpm test` | Vitest single run |
| `pnpm test:watch` | Vitest watch mode |
| `pnpm test:db` | Start Docker Postgres + run migrations |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier check |
| `pnpm check` | Prettier write + ESLint fix |
| `pnpm tsc --noEmit` | TypeScript type check |
| `pnpm db:generate` | Generate Drizzle migration from schema changes |
| `pnpm db:migrate` | Run pending migrations |
| `pnpm db:studio` | Open Drizzle Studio |
| `pnpm eval` | Prompt quality evals (needs API key + fixtures) |
| `pnpm eval:compare` | promptfoo multi-model comparison |

## Testing

```mermaid
flowchart TD
    T[pnpm test] --> GLOBAL[global-setup.ts\nstart Docker Postgres\ncreate fluency_test DB\nrun migrations]
    GLOBAL --> EACH[beforeEach: cleanDb\ntruncate all tables]
    EACH --> TESTS[*.test.ts files\nrun against real DB]
```

**Key rules:**
- No mocking of the database — all tests hit a real Postgres in Docker.
- `singleFork: true` in `vitest.config.ts` — all test files share one DB pool.
- `cleanDb()` truncates every table before each test so tests are isolated.
- Tests live next to their source files (`assess-r2.test.ts` beside `assess-r2.ts`).

## Adding a database table

1. Edit `src/server/db/schema.ts`
2. Run `pnpm db:generate` — Drizzle produces a new SQL file in `drizzle/`
3. Run `pnpm db:migrate` — applies the migration
4. Add CRUD functions to `src/server/db/repository.ts`
5. Import from the repository in handlers — never import Drizzle directly in handlers

## Adding a shadcn component

```bash
pnpm dlx shadcn@latest add <component>
```

The project uses the **nova** preset. Components are installed to `src/frontend/components/ui/`.

## Adding a new API endpoint

```mermaid
flowchart LR
    1[src/server/routes/foo.ts\nregister HTTP verb + path] --> 2[src/server/handlers/foo.ts\nvalidate input, call service]
    2 --> 3[src/server/services/foo.ts\nbusiness logic, no Hono]
    3 --> 4[src/server/db/repository.ts\nDB access if needed]
    1 --> 5[src/server/index.ts\napp.route 'slash api' fooRoute]
```

## Adding a frontend route

TanStack Router is file-based. Create `src/frontend/routes/my-page.tsx`:

```typescript
import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/my-page')({
  beforeLoad: ({ context: { queryClient } }) => {
    if (!queryClient.getQueryData(['me'])) throw redirect({ to: '/login' })
  },
  component: MyPage,
})
```

The router plugin auto-regenerates `src/frontend/routeTree.gen.ts` on save. Do not edit that file manually.

## Path aliases

Both `@/` and `#/` resolve to `src/frontend/`. Prefer `@/` to match shadcn convention.

```typescript
import { Button } from '@/components/ui/button'
import { useAssessments } from '@/features/assessments/hooks/useAssessments'
```

## Eval suite

The eval suite lives in `evals/` and is completely isolated from the main server (no DB, no Docker). It only needs `OPENROUTER_API_KEY` and fixture files.

```
evals/
  lib/runner.ts           — generateObject wrapper + audio extraction
  fixtures/               — transcript-b1.txt, transcript-b2.txt (gitignored MP4s)
  cefr-schema.eval.ts     — structural validity tests
  cefr-level.eval.ts      — calibration tests (±1 level tolerance)
  promptfooconfig.yaml    — multi-model / multi-variant comparison
  provider.mjs            — custom promptfoo provider
```

The runner supports two A/B dimensions:
- `transcriptMode: 'raw' | 'framed'` — baseline vs ASR-framed transcript
- `pipeline: 'single' | 'dual'` — single call vs dual parallel calls

Audio fixture files (`.mp4`) are gitignored. Place real interview recordings in `evals/fixtures/` before running.

## Production deployment

The server serves the frontend from `dist/` when `NODE_ENV=production`:

```bash
pnpm build         # produces dist/
NODE_ENV=production pnpm start
```

The SPA fallback serves `dist/index.html` for any non-API GET that doesn't match a static file.

Required infrastructure:
- PostgreSQL (managed or self-hosted)
- Cloudflare R2 bucket with CORS configured to allow PUT from the app origin
- Google OAuth app with the production redirect URI registered
