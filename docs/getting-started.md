# Fluency Checker API — Complete Guide

Fluency Checker API is the automated English fluency assessment service behind the English Coordinator platform ([english-coordinator-1](https://github.com/ravnhq/english-coordinator-1)), which calls its `/assess` endpoint for every score. It takes a recording of an English conversation, runs it through a multimodal LLM pipeline, and returns a structured CEFR-aligned report (A1–C2) across 9 linguistic dimensions — streamed in real time.

---

## Table of contents

1. [What it does and why](#1-what-it-does-and-why)
2. [Architecture](#2-architecture)
3. [Local development setup](#3-local-development-setup)
4. [Codebase map](#4-codebase-map)
5. [Day-to-day development](#5-day-to-day-development)
6. [Assessment pipeline in depth](#6-assessment-pipeline-in-depth)
7. [Next steps — ordered by impact](#7-next-steps-ordered-by-impact)
8. [Deploying to Railway](#8-deploying-to-railway)

---

## 1. What it does and why

**The problem:** hiring managers are not language assessors. Their judgment is impression-based, inconsistent, and potentially biased. The one qualified person — the English teacher — is a bottleneck who can't sit in on every interview.

**What this tool does:** takes a recording, extracts the audio, sends it to a multimodal LLM via OpenRouter, and produces a scored report. The teacher's expertise is encoded into the prompt and scoring framework; the tool scales it.

**The hard part is not the UI or the database.** The hard part is getting the LLM to listen to the audio instead of reading the transcript. Multimodal models like Gemini default to anchoring on text — ignoring audio ~16–33% of the time when a transcript is present (Gadhia et al., arXiv 2602.11488). The entire pipeline architecture exists to fight this.

---

## 2. Architecture

Two processes run in one repository. In development they run concurrently. In production the Hono server also serves the compiled frontend as static files.

```
Browser → Vite :8081 (dev) → /api/* proxied → Hono :8082
                                                    ↓
                                        PostgreSQL (Docker / Railway)
                                        Cloudflare R2  (file storage)
                                        OpenRouter     (LLM routing)
                                        Grain API      (optional recording source)
                                        Google OAuth   (authentication)
```

### Assessment flow (main path)

```
1. Browser selects a file
2. GET /api/upload-url  → server issues a presigned R2 PUT URL
3. Browser PUT → R2 directly (never touches the Node.js server memory)
4. Browser POST /api/assess/r2 {objectKey, model, candidateName, transcript, pipeline}
5. Server streams file from R2 to disk → ffmpeg (mono 16 kHz MP3)
6. Two parallel LLM calls via OpenRouter:
     Call 1 (delivery): audio only → pronunciation, fluency, accent, interaction
     Call 2 (content):  transcript only → vocabulary, grammar, coherence, pragmatics, taskAchievement
7. Scores merged, overall level computed (conservative median), confidence flagged
8. Result stored in PostgreSQL
9. SSE stream pushes each stage to the browser in real time
10. R2 object deleted (finally block — always runs)
```

The dual-call split is the key architectural decision: the delivery call receives **no transcript at all**, so the model is forced to listen to the audio. Transcript dominance is eliminated at the architecture level, not just through prompt instructions. See [assessment pipeline](#6-assessment-pipeline-in-depth) for more detail.

### Backend layers

```
routes/      — Hono route wiring only, no logic
handlers/    — Read context, validate input, call services
services/    — Pure business logic, zero Hono dependency (directly testable)
db/          — repository.ts is the only place that touches Drizzle/SQL
```

This layering is enforced in code review. Services have zero knowledge of Hono's `Context`. Handlers have zero SQL. Routes have zero logic.

---

## 3. Local development setup

### Prerequisites

- Node.js ≥ 20
- pnpm ≥ 10
- Docker (for the test database)

### Step 1 — Environment file

```bash
cp .env.example .env
```

Fill in the values:

| Variable | What it is | Where to get it |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | Local default: `postgresql://postgres:postgres@localhost:5434/fluency` |
| `OPENROUTER_API_KEY` | API key for LLM routing | openrouter.ai → Keys |
| `GOOGLE_CLIENT_ID` | OAuth app client ID | Google Cloud Console → Credentials |
| `GOOGLE_CLIENT_SECRET` | OAuth app client secret | Google Cloud Console → Credentials |
| `R2_ACCOUNT_ID` | Cloudflare account ID | Cloudflare dashboard → R2 |
| `R2_BUCKET` | R2 bucket name | Cloudflare dashboard → R2 |
| `R2_ACCESS_KEY_ID` | R2 access key | Cloudflare R2 → Manage R2 API Tokens |
| `R2_SECRET_ACCESS_KEY` | R2 secret key | Cloudflare R2 → Manage R2 API Tokens |
| `CORS_ORIGIN` | The app's public URL | `http://localhost:8081` for local dev |

`CORS_ORIGIN` plays a special role: it is also used to construct the Google OAuth redirect URI (`${CORS_ORIGIN}/api/auth/google`). If this is wrong, login silently fails. In development it must be `http://localhost:8081`.

### Step 2 — Install and start

```bash
pnpm install

# Start Docker Postgres and run migrations
pnpm test:db

# Start both processes (Vite on 8081, Hono API on 8082)
pnpm dev
```

Open `http://localhost:8081`. Log in with Google.

### Step 3 — Verify connectivity

Run these smoke tests before writing any code after a fresh credentials setup:

```bash
# Tests the OpenRouter key and a specific model
pnpm exec tsx --env-file=.env scripts/test-openrouter.ts
pnpm exec tsx --env-file=.env scripts/test-openrouter.ts google/gemini-2.5-flash

# Tests R2 credentials (upload + download + delete)
pnpm exec tsx --env-file=.env scripts/test-r2.ts
```

Both scripts print `✓` or `✗` with the full error body if something is misconfigured.

### Google OAuth for local dev

The redirect URI `http://localhost:8081/api/auth/google` must be registered in Google Cloud Console:

1. Go to [console.cloud.google.com](https://console.cloud.google.com) → APIs & Services → Credentials
2. Open the OAuth 2.0 Client ID
3. Under **Authorized redirect URIs**, add `http://localhost:8081/api/auth/google`
4. Save

---

## 4. Codebase map

```
src/
  frontend/                     React 19 + TanStack Router + shadcn/ui (nova preset)
    routes/                     File-based pages — do not edit routeTree.gen.ts
      __root.tsx                Root layout: QueryClient, auth guard
      login.tsx                 Login page
      assessments/              Assessments dashboard and detail sheet
      settings/                 Grain token configuration
    features/
      assessments/              Assessment cards, new dialog, Grain picker, SSE hooks
      settings/                 Settings form and hooks
      shell/                    Navbar, layout shell
    components/ui/              shadcn/ui component library
    hooks/                      useModels, useModelConfig
    lib/                        format.ts, sse-events.ts, transcript.ts, utils.ts

  server/
    config/env.ts               Single point for all process.env reads + validation
    routes/                     Hono route wiring (no logic)
    handlers/                   Context-aware request handlers
    services/
      assessment.ts             Core LLM pipeline: callLLM, callLLMDual, merge, confidence
      assessment-schema.ts      Zod schemas for generateObject
      prompt.ts                 System prompt builders + placeholder replacement
      audio.ts                  ffmpeg extraction (R2 stream → mono 16kHz MP3)
      r2.ts                     R2 client: presigned URLs, stream, put, delete
      grain.ts                  Grain API client
      system-prompt.txt         Single-call system prompt
      system-prompt-delivery.txt  Dual-call delivery dimensions
      system-prompt-content.txt   Dual-call content dimensions
    db/
      schema.ts                 Drizzle schema (tables below)
      repository.ts             All DB access — import from here, never import Drizzle in handlers
      migrate.ts                Migration runner
    middleware/
      session.ts                Session guard: joins sessions → users on every protected request
      errorHandler.ts           Maps raw errors to safe JSON responses

evals/                          Prompt quality suite — no Docker, no DB needed
  lib/runner.ts                 generateObject wrapper + audio extraction
  fixtures/                     Transcript + MP4 fixtures (MP4s gitignored)
  cefr-schema.eval.ts           Structural validity tests
  cefr-level.eval.ts            Calibration tests (±1 level tolerance)
  promptfooconfig.yaml          Multi-model / multi-variant comparison

drizzle/                        SQL migration files (generated — do not edit)
scripts/                        Smoke tests: test-openrouter.ts, test-r2.ts
infra/aws/                      AWS Terraform infra (not the active deployment target)
```

### Database tables

| Table | Purpose |
|---|---|
| `users` | Created on first Google login. `id` is Google's stable `sub` claim. |
| `sessions` | One row per browser session. 30-day absolute expiry. |
| `assessments` | Core record. `status`: processing → completed \| failed. `result_json` holds the full scored output. |
| `upload_intents` | Tracks presigned PUT URLs. `consumeUploadIntent` is atomic — prevents replay attacks. |
| `settings` | Generic key-value per user (current keys: `grain_api_token`, `grain_enabled`). |

### Path aliases

Both `@/` and `#/` resolve to `src/frontend/`. Always use `@/` — it matches the shadcn convention.

```typescript
import { Button } from '@/components/ui/button'
import { useAssessments } from '@/features/assessments/hooks/useAssessments'
```

---

## 5. Day-to-day development

### Scripts reference

| Script | What it does |
|---|---|
| `pnpm dev` | Vite + Hono concurrently |
| `pnpm dev:ui` | Vite only |
| `pnpm dev:api` | Hono only (requires `.env`) |
| `pnpm build` | Vite production build → `dist/` |
| `pnpm start` | Run production server (serves `dist/` + API) |
| `pnpm test` | Vitest single run |
| `pnpm test:watch` | Vitest watch mode |
| `pnpm test:db` | Start Docker Postgres + run migrations |
| `pnpm tsc --noEmit` | TypeScript type check |
| `pnpm lint` | ESLint |
| `pnpm check` | prettier --write + eslint --fix |
| `pnpm db:generate` | Generate Drizzle migration from schema changes |
| `pnpm db:migrate` | Run pending migrations |
| `pnpm db:studio` | Open Drizzle Studio |
| `pnpm eval` | Prompt quality evals |
| `pnpm eval:compare` | promptfoo multi-model comparison |
| `pnpm eval:view` | Open promptfoo results UI |

### Running tests

Tests hit a real Postgres in Docker — no mocks. Docker must be running before `pnpm test`.

The global setup (`src/server/test/global-setup.ts`) starts the container, creates the `fluency_test` database, and runs migrations automatically on first run. Each test calls `cleanDb()` in `beforeEach` to reset state. All test files share one DB pool (`singleFork: true`).

Test files are colocated with source files: `assess-r2.test.ts` lives next to `assess-r2.ts`.

### Adding a new API endpoint

Follow the layering strictly — no skipping:

```
1. src/server/routes/foo.ts       register HTTP verb + path
2. src/server/handlers/foo.ts     validate input, call service, return response
3. src/server/services/foo.ts     business logic, no Hono dependency
4. src/server/db/repository.ts    add DB queries if needed
5. src/server/index.ts            app.route('/api', fooRoute)
```

### Adding a database table

```bash
# 1. Edit src/server/db/schema.ts
pnpm db:generate   # generates SQL in drizzle/
pnpm db:migrate    # applies it to the running DB
# 2. Add CRUD functions to src/server/db/repository.ts
```

Never import Drizzle directly in handlers. All DB access goes through `repository.ts`.

### Adding a frontend route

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

The router plugin auto-regenerates `routeTree.gen.ts` on save. Do not edit that file manually.

### Adding a shadcn component

```bash
pnpm dlx shadcn@latest add <component>
# Components land in src/frontend/components/ui/
```

The project uses the **nova** preset.

### Running the eval suite

The eval suite in `evals/` tests prompt quality independently of the main server. It only needs `OPENROUTER_API_KEY` and audio fixture files (MP4 interviews placed in `evals/fixtures/` — gitignored).

The runner supports two A/B dimensions: `transcriptMode` (raw vs framed) and `pipeline` (single vs dual call).

```bash
pnpm eval           # structural + calibration tests
pnpm eval:compare   # multi-model comparison via promptfoo
pnpm eval:view      # open results UI
```

---

## 6. Assessment pipeline in depth

### Entry points

| Source | Handler | When |
|---|---|---|
| Browser upload | `POST /api/assess/r2` | Main path — browser uploads to R2 first |
| Grain | `POST /api/assess/grain` | Grain.ai recording picked from the UI |
| Multipart | `POST /api/assess/multipart` | Legacy / direct testing |

All three converge on the same core: ffmpeg audio extraction → LLM call(s) → store result.

### Why ffmpeg at 16 kHz mono MP3

Human voice occupies 0–8 kHz. 16 kHz sample rate captures all of it (Nyquist). Going lower (8 kHz) loses 4–8 kHz where sibilants live — relevant for pronunciation scoring. Going higher wastes tokens with no accuracy gain. Mono is chosen because scoring one speaker in a stereo recording adds nothing. MP3 via `libmp3lame` compresses speech well and is accepted by all target models. `ffmpeg-static` ships a statically-linked binary as an npm package so the server has a guaranteed ffmpeg version in both dev and production without installing it on the host.

### The dual-call pipeline (default)

Two `generateObject` calls run in `Promise.all`:

```
Call 1 — delivery (audio only, no transcript)
  Input:  mono 16kHz MP3
  Output: pronunciation, fluency, accent, interaction + deliverySummary

Call 2 — content (transcript only, no audio)
  Input:  transcript text
  Output: vocabulary, grammar, coherence, pragmatics, taskAchievement + contentSummary
```

The delivery call has no transcript in the request at all — the model cannot anchor on text that isn't there. This eliminates transcript dominance entirely for audio-dependent dimensions. The content call has no audio — it focuses purely on language patterns in the transcript.

The single-call pipeline (legacy) sends audio + transcript together and scores all 9 dimensions at once. It's still available via `pipeline: "single"` but the dual-call is the default and recommended path.

### Overall level and confidence

`overallLevel` is always recomputed from the 9 dimension scores server-side, never trusted from the model. The algorithm is the conservative median: 5th value of 9 sorted ascending. This is intentionally conservative to reduce inflation at the B1/B2 boundary.

`computeConfidence` inspects the dimension spread:

- All dimensions within 1 level of each other → `high`
- Spread of 2 → `medium`
- Spread ≥ 3 or overall level is B1/B2 → `low` (B2 F1 = 0.68 in published research — the model is wrong ~32% of the time at this boundary)

Both values are stored in `result_json` and surfaced in the UI as badges and banners.

### SSE event sequence

```
POST /api/assess/r2
  → data: {"stage":"created","assessmentId":"…"}
  → data: {"stage":"extracting_audio"}
  → data: {"stage":"assessing"}
  → data: {"stage":"done","result":{…}}
  (or)
  → data: {"error":"<sanitised message>"}
```

The browser invalidates the React Query `['assessments']` cache on `created` (adds the card immediately) and `done` (fills in the result). No polling required.

---

## 7. Next steps — ordered by impact

These are the concrete pipeline improvements identified from the research. See [`llm-configuration.md`](./llm-configuration.md) for the full research backing and implementation code.

### Do now (1 day or less)

**1. Add calibration examples to the system prompt**

This is the single biggest accuracy lever. Adding one labeled speech excerpt per CEFR level to the system prompt moves QWK from ~0.50 to ~0.81 (Yancey et al., 2023). The current prompts in `src/server/services/system-prompt-*.txt` have descriptive rubrics but no concrete speech samples.

Action: one session with the English teacher to extract and label 6 short candidate excerpts. Format:

```
**B1 example (labeled by certified assessor):**
"In my last job I was responsible for coordinate the team and make sure
the deadline was respected. Sometimes was difficult because the team
is in different timezone."
→ Grammar: B1 — systematic preposition errors, tense inconsistency
→ Fluency: B1 — maintains speech but uneven tempo, mid-sentence restarts
```

**2. Fix the transcript framing in `src/server/services/assessment.ts`**

The current label presents the transcript as authoritative. One line change reduces transcript dominance from ~16–33% to ~3–5%:

```typescript
// Current
{ type: 'text', text: `Transcript:\n${transcript}` }

// Fix
{ type: 'text', text: `Auto-generated transcript (ASR output — may contain errors. For pronunciation, fluency, and accent: trust the audio, not this text):\n${transcript}` }
```

### Next sprint (2–3 days)

**3. Surface confidence in the UI**

`computeConfidence` runs and the value is stored in `result_json`, but it is not yet prominently surfaced. The B1/B2 boundary has published F1 = 0.68 — hiding that uncertainty behind a confident label is misleading for the hiring manager.

Action: show the confidence badge on the assessment card and add a "recommend human review" prompt when confidence is `low` or the overall level is B1 or B2.

**4. Inject pre-computed acoustic features**

`ffmpeg-static` is already in the pipeline for audio extraction. The same step can be extended to run ffmpeg's `silencedetect` and `astats` filters, computing speech rate, pause ratio, and filler rate server-side. These are injected as structured numbers before the LLM call — making the features that most predict CEFR level (speech rate r = 0.89, silence ratio r = −0.36) explicit and harder for the model to ignore.

The full implementation (VTT parsing, candidate audio extraction, acoustic feature computation) is in [`llm-configuration.md § 5`](./llm-configuration.md#5-acoustic-features).

### Before scaling

**5. Track per-L1 accuracy**

Once ~100 labeled assessments exist, group QWK by candidate native language. Published research shows QWK ranging from 0.66 (Telugu L1) to 0.89 (Spanish L1) with identical prompts. At hiring scale this becomes a legal issue under EU AI Act and NYC Local Law 144.

---

## 8. Deploying to Railway

### Overview

Railway hosts the app as a Docker container and provides a managed PostgreSQL database. The container entrypoint runs migrations automatically on every startup, then starts the server.

The deploy sequence:
1. Create the Railway project → get the public URL
2. Register the OAuth redirect URI in Google Cloud Console
3. Configure R2 CORS
4. Set environment variables in Railway
5. Deploy

### Step 1 — Create the Railway project

1. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub repo
2. Connect the repository and select the branch to auto-deploy
3. Add a **PostgreSQL** database service — Railway sets `DATABASE_URL` on the app service automatically
4. Under the web service settings, Railway assigns a public domain like `fluency-checker.up.railway.app` — note it

### Step 2 — Register the Google OAuth redirect URI

`CORS_ORIGIN` controls both the CORS policy and the OAuth redirect URI. The server constructs the redirect URI as:

```typescript
// src/server/routes/auth.ts
const APP_URL = env.CORS_ORIGIN.replace(/\/$/, '')
const REDIRECT_URI = `${APP_URL}/api/auth/google`
```

So if `CORS_ORIGIN=https://fluency-checker.up.railway.app`, the redirect URI is `https://fluency-checker.up.railway.app/api/auth/google`. **This exact URI must be registered in Google Cloud Console or login will fail silently.**

In [Google Cloud Console](https://console.cloud.google.com) → APIs & Services → Credentials → your OAuth 2.0 Client ID:

- Under **Authorized redirect URIs**, add:
  - Production: `https://fluency-checker.up.railway.app/api/auth/google` (your Railway domain)
  - Local dev: `http://localhost:8081/api/auth/google`
- Save and copy the **Client ID** and **Client secret** if you don't have them already

### Step 3 — Configure Cloudflare R2 CORS

Recordings are uploaded directly from the browser to R2 via presigned PUT URLs. Without a CORS policy, the browser upload fails before anything reaches the server.

In the Cloudflare dashboard → R2 → your bucket → Settings → CORS Policy:

```json
[
  {
    "AllowedOrigins": ["https://fluency-checker.up.railway.app"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "Content-Length"],
    "MaxAgeSeconds": 3600
  },
  {
    "AllowedOrigins": ["http://localhost:8081"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "Content-Length"],
    "MaxAgeSeconds": 3600
  }
]
```

### Step 4 — Set environment variables in Railway

In Railway → your service → Variables:

| Variable | Value | Notes |
|---|---|---|
| `CLOUD_PROVIDER` | `railway` | Tells the entrypoint which mode to run in |
| `NODE_ENV` | `production` | Enables static file serving from `dist/` |
| `CORS_ORIGIN` | `https://fluency-checker.up.railway.app` | Your Railway domain — also drives OAuth redirect URI |
| `PORT` | `8082` | Must match the port the Hono server listens on |
| `OPENROUTER_API_KEY` | `sk-or-…` | From openrouter.ai |
| `GOOGLE_CLIENT_ID` | `…` | From Google Cloud Console |
| `GOOGLE_CLIENT_SECRET` | `…` | From Google Cloud Console |
| `R2_ACCOUNT_ID` | `…` | Cloudflare account ID |
| `R2_BUCKET` | `…` | R2 bucket name |
| `R2_ACCESS_KEY_ID` | `…` | R2 API token access key |
| `R2_SECRET_ACCESS_KEY` | `…` | R2 API token secret |

**Do not set `DATABASE_URL`** — the Railway PostgreSQL plugin sets it automatically on the service.

### Step 5 — Deploy

Railway deploys automatically when you push to the connected branch. You can also trigger a manual deploy from the Railway dashboard → Deploy.

On startup the container logs:

```
[entrypoint] Running on Railway.
[entrypoint] Running database migrations…
[entrypoint] Starting server…
API server running at http://localhost:8082
```

If migrations fail the container exits immediately — check the logs for the SQL error before redeploying.

### Checking logs and troubleshooting

In Railway → your service → Logs. Or via the Railway CLI:

```bash
npm install -g @railway/cli
railway login
railway logs
```

Common issues:

| Symptom | Likely cause |
|---|---|
| Login redirects to `/login?error=auth_failed` | `CORS_ORIGIN` doesn't match the redirect URI registered in Google Cloud Console |
| File upload hangs or fails with CORS error in browser console | R2 CORS policy missing or `AllowedOrigins` doesn't match `CORS_ORIGIN` |
| Container exits immediately on startup | Missing required env var — check entrypoint error message in logs |
| `Assessment failed — please try again` in the UI | OpenRouter API key invalid or rate limited — run the smoke test locally |
| Migrations fail on deploy | New migration SQL has an error — run `pnpm db:migrate` locally against a clean DB to verify |

### Rotating credentials

Update the variable in Railway → Variables → edit the value. Railway automatically redeploys the service to pick up the change.
