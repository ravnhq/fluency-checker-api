# Fluency Checker

An AI-powered English fluency assessment tool for technical interviews. Upload or stream a recording, and the app produces a CEFR-aligned report covering vocabulary, grammar, fluency, coherence, pronunciation, and accent.

## Stack

| Layer    | Tech                                                              |
| -------- | ----------------------------------------------------------------- |
| Frontend | React 19, TanStack Router, TanStack Query, shadcn/ui, Tailwind v4 |
| Backend  | Hono on Node.js (`@hono/node-server`)                             |
| Database | PostgreSQL via Drizzle ORM                                        |
| AI       | OpenRouter (Gemini, GPT-4o audio models)                          |
| Storage  | Cloudflare R2 (S3-compatible)                                     |
| Auth     | Google OAuth via `@hono/oauth-providers`                          |

## Getting Started

```bash
pnpm install
cp .env.example .env   # fill in the required env vars (see below)
pnpm dev               # starts Vite (port 8081) + Hono API (port 8082) concurrently
```

### Required environment variables

| Variable               | Description                       |
| ---------------------- | --------------------------------- |
| `OPENROUTER_API_KEY`   | OpenRouter API key for LLM access |
| `R2_ACCOUNT_ID`        | Cloudflare R2 account ID          |
| `R2_ACCESS_KEY_ID`     | R2 access key                     |
| `R2_SECRET_ACCESS_KEY` | R2 secret key                     |
| `R2_BUCKET`            | R2 bucket name                    |
| `GOOGLE_CLIENT_ID`     | Google OAuth client ID            |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret        |

## R2 Bucket Configuration

### CORS rule

The bucket must allow PUT requests from the browser. Apply this CORS rule in the Cloudflare dashboard (**R2 → your bucket → Settings → CORS**):

```json
[
  {
    "AllowedOrigins": ["https://your-domain.com"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

> During local development use `http://localhost:8081` as the allowed origin.

### Object lifecycle policy

Add a lifecycle rule on the `recordings/` prefix with a **7-day TTL**. This automatically cleans up orphaned files (e.g. from failed or abandoned assessments) so storage costs stay bounded.

## Scripts

```bash
pnpm dev          # frontend + API (concurrent)
pnpm dev:ui       # Vite only
pnpm dev:api      # Hono API only
pnpm build        # production build
pnpm test         # run all tests (single pass)
pnpm test:watch   # run tests in watch mode
pnpm test:db      # start Docker Postgres + run migrations
pnpm lint         # ESLint
pnpm format       # Prettier check
pnpm check        # Prettier write + ESLint fix
pnpm db:generate  # generate Drizzle migrations
pnpm db:migrate   # run migrations against DATABASE_URL
pnpm db:studio    # open Drizzle Studio
```

## Architecture

Two processes, one repo:

```
src/
├── frontend/          # React app (Vite)
│   ├── routes/        # TanStack Router file-based routes
│   ├── features/      # Feature modules (assessments, etc.)
│   ├── components/    # Shared UI components (shadcn)
│   └── main.tsx
└── server/            # Hono API
    ├── config/        # env.ts — centralised process.env reads
    ├── types/         # HonoEnv, SessionUser
    ├── middleware/     # session guard, error handler
    ├── services/      # Pure business logic (no Hono Context)
    ├── handlers/      # Context-aware request handlers
    ├── routes/        # Wiring only — registers handlers on Hono app
    └── db/            # Drizzle schema, repository, migrations
```

The clean `services/` → `handlers/` → `routes/` separation keeps business logic free of HTTP context, which makes it directly testable.

## Testing

Tests use a real PostgreSQL database in Docker — no mocking.

### Prerequisites

Docker must be running. The test suite starts the container automatically.

### Run tests

```bash
pnpm test
```

On first run, the global setup will:

1. Start `docker compose up -d`
2. Create a `fluency_test` database
3. Run all Drizzle migrations against it

Subsequent runs skip Docker startup if the container is already running.

### Test structure

| Layer                | File                                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| Pure functions       | `services/grain.test.ts`, `services/assessment.test.ts`, `services/prompt.test.ts`                          |
| Validators           | `lib/validation.test.ts`                                                                                    |
| Repository (real DB) | `db/repository.test.ts`                                                                                     |
| Handlers (real DB)   | `handlers/me.test.ts`, `handlers/assessments.test.ts`, `handlers/models.test.ts`, `handlers/upload.test.ts` |

Each DB test calls `cleanDb()` in `beforeEach` to truncate all tables, then seeds the required fixtures. Tests are isolated and can run in any order.

### Test infrastructure files

- `vitest.config.ts` — vitest config; `singleFork: true` keeps all tests in one process sharing the DB pool
- `src/server/test/global-setup.ts` — Docker + DB creation + migrations (runs once)
- `src/server/test/helpers.ts` — `cleanDb()` and `seedUser()` utilities

## Database

Migrations live in `drizzle/`. To generate a new migration after changing `src/server/db/schema.ts`:

```bash
pnpm db:generate
pnpm db:migrate
```
