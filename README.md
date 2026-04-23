# FluentCheck

An AI-powered English fluency assessment platform for hiring teams. Upload or stream a meeting recording and receive a structured CEFR report across 9 dimensions — vocabulary, grammar, fluency, coherence, pronunciation, accent, interaction, pragmatics, and task achievement.

> **Full documentation lives in [`docs/`](./docs/README.md).**

---

## Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19 · TanStack Router · TanStack Query · shadcn/ui (nova) · Tailwind v4 · Vite |
| Backend | Hono · @hono/node-server · Node.js |
| Database | PostgreSQL · Drizzle ORM |
| AI | OpenRouter → Gemini 2.x/3.x · GPT-4o Audio |
| Storage | Cloudflare R2 (S3-compatible) |
| Auth | Google OAuth · 30-day sessions |

## How it works

```mermaid
sequenceDiagram
    participant R as Recruiter
    participant FE as Frontend
    participant BE as Backend
    participant R2 as Cloudflare R2
    participant LLM as OpenRouter LLM

    R->>FE: Select recording + candidate name
    FE->>BE: GET /api/upload-url
    BE-->>FE: presigned PUT URL
    FE->>R2: PUT file (direct, bypasses server)
    FE->>BE: POST /api/assess/r2
    BE->>R2: stream file
    BE->>BE: ffmpeg → mono 16kHz MP3
    par Dual-call pipeline
        BE->>LLM: delivery call (audio only)\npronunciation · fluency · accent · interaction
        BE->>LLM: content call (transcript only)\nvocabulary · grammar · coherence · pragmatics · taskAchievement
    end
    LLM-->>BE: structured JSON (Zod-validated)
    BE-->>FE: SSE stream → {stage: done, result}
    FE-->>R: CEFR report with confidence flag
```

## Quick start

```bash
pnpm install
cp .env.example .env      # fill in required variables (see below)
pnpm test:db              # start Docker Postgres + run migrations
pnpm dev                  # Vite :8081 + Hono :8082
```

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `OPENROUTER_API_KEY` | ✅ | OpenRouter API key |
| `R2_ACCOUNT_ID` | ✅ | Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | ✅ | R2 access key |
| `R2_SECRET_ACCESS_KEY` | ✅ | R2 secret key |
| `R2_BUCKET` | ✅ | R2 bucket name |
| `GOOGLE_CLIENT_ID` | ✅ | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | ✅ | Google OAuth client secret |
| `CORS_ORIGIN` | — | Allowed origin (default: `http://localhost:8081`) |
| `PORT` | — | API port (default: `8082`) |

## Connectivity smoke tests

```bash
pnpm exec tsx --env-file=.env scripts/test-openrouter.ts
pnpm exec tsx --env-file=.env scripts/test-r2.ts
```

## R2 bucket setup

**CORS rule** (R2 → bucket → Settings → CORS):
```json
[{
  "AllowedOrigins": ["https://your-domain.com"],
  "AllowedMethods": ["PUT"],
  "AllowedHeaders": ["Content-Type"],
  "MaxAgeSeconds": 3600
}]
```

**Lifecycle rule:** add a 7-day TTL on the `recordings/` prefix to automatically purge orphaned files from failed assessments.

## Scripts

```bash
pnpm dev           # frontend + API concurrent
pnpm build         # production build → dist/
pnpm test          # all tests (real Postgres in Docker)
pnpm test:db       # start Docker Postgres + migrations
pnpm lint          # ESLint
pnpm check         # Prettier write + ESLint fix
pnpm db:generate   # generate Drizzle migration
pnpm db:migrate    # run pending migrations
pnpm db:studio     # Drizzle Studio web UI
pnpm eval          # prompt quality evals
pnpm eval:compare  # promptfoo multi-model comparison
```

## Testing

Tests run against a real PostgreSQL database in Docker — no mocking.

```bash
pnpm test
```

The global setup starts the container, creates `fluency_test`, and runs all migrations. Each test calls `cleanDb()` in `beforeEach` to truncate tables. Tests are fully isolated and share one DB pool (`singleFork: true`).

## Documentation

| Doc | Contents |
|-----|---------|
| [`docs/architecture.md`](./docs/architecture.md) | System design, technology decisions, data flow diagrams |
| [`docs/assessment-pipeline.md`](./docs/assessment-pipeline.md) | End-to-end pipeline, dual-call LLM design, confidence flagging |
| [`docs/database.md`](./docs/database.md) | Schema ERD, table descriptions, migration history |
| [`docs/api.md`](./docs/api.md) | All endpoints with request/response shapes |
| [`docs/development.md`](./docs/development.md) | Local setup, adding endpoints/routes/components |
| [`docs/llm-configuration.md`](./docs/llm-configuration.md) | Research-backed accuracy roadmap (calibration, acoustic features) |
