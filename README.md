# Fluency Checker API

AI-powered English fluency assessment, delivered as an API. Send a recording and get back a structured CEFR report across 9 dimensions — vocabulary, grammar, fluency, coherence, pronunciation, accent, interaction, pragmatics, and task achievement.

Fluency Checker API is the fluency-scoring service behind the **English Coordinator** platform. English Coordinator — the app Ravn's English Coordinator team runs its English program from (set and track levels, log reviews, assign homework, collect rated recordings) — **calls this service's external `/assess` API** to score recordings; every rating and timestamped note it shows is generated here. This repo is that API, plus its own operator UI for running assessments directly.

> **This API:** [ravnhq/fluency-checker-api](https://github.com/ravnhq/fluency-checker-api) · **Consumer:** [ravnhq/english-coordinator-1](https://github.com/ravnhq/english-coordinator-1)
> **Full documentation lives in [`docs/`](./docs/README.md).**

---

## Where it fits

**English Coordinator** ([ravnhq/english-coordinator-1](https://github.com/ravnhq/english-coordinator-1)) is the product the team uses day to day: a coordinator/admin view over the whole roster (levels, history, reviews, homework, recordings) and a per-member self-service view. It calls this API for every score.

- **English Coordinator owns** the roster, levels, reviews, homework, and per-member access rules — members see only their own data; the coordinator sees everyone they manage.
- **Fluency Checker API owns** the scoring: recordings (uploaded or pulled from Grain) run through the AI assessment pipeline and come back as a structured CEFR report across 9 dimensions (vocabulary, grammar, fluency, coherence, pronunciation, accent, interaction, pragmatics, task achievement) with timestamped, evidence-backed feedback.

**Integration point:** English Coordinator authenticates with an API key and POSTs recordings to the external `/assess` endpoint. This repo is that API, plus its own operator UI for running assessments directly.

## Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19 · TanStack Router · TanStack Query · shadcn/ui (nova) · Tailwind v4 · Vite |
| Backend | Hono · @hono/node-server · Node.js |
| Database | PostgreSQL · Drizzle ORM |
| AI | OpenRouter → Gemini 2.x/3.x · GPT-4o Audio |
| Storage | Cloudflare R2 (S3-compatible) |
| Auth | Google OAuth · 30-day sessions |

## How the assessment pipeline works

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant FE as Frontend
    participant BE as Backend
    participant R2 as Cloudflare R2
    participant LLM as OpenRouter LLM

    C->>FE: Select recording + candidate name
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
    FE-->>C: CEFR report with confidence flag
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
