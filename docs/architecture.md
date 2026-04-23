# Architecture

## System overview

Two processes, one repository. In development they run concurrently; in production the Hono server also serves the compiled frontend as static files.

```mermaid
graph TB
    subgraph Browser
        FE[React 19 + TanStack Router\nport 8081 in dev]
    end

    subgraph "Node.js server (port 8082)"
        API[Hono API]
        MW[Session middleware]
        SVC[Services\nassessment · audio · r2 · grain · prompt]
        DB_LAYER[Repository\nDrizzle ORM]
    end

    subgraph "External services"
        R2[Cloudflare R2\nS3-compatible storage]
        OR[OpenRouter\nmodel router]
        G[Grain API\nrecording source]
        GG[Google OAuth]
        PG[(PostgreSQL)]
    end

    FE -- "/api/*  (proxied in dev)" --> API
    API --> MW --> SVC
    SVC --> DB_LAYER --> PG
    SVC --> R2
    SVC --> OR
    SVC --> G
    API --> GG
```

## Repository layout

```
fluency-checker/
├── src/
│   ├── frontend/          # Vite + React app
│   │   ├── routes/        # File-based TanStack Router pages
│   │   ├── features/      # Feature modules (assessments, settings, shell)
│   │   ├── components/    # shadcn/ui component library
│   │   ├── hooks/         # Shared hooks (useModels, etc.)
│   │   └── lib/           # Utilities (format, sse-events, etc.)
│   └── server/            # Hono API
│       ├── config/        # env.ts — centralised env reads + validation
│       ├── db/            # Drizzle schema, migrations, repository
│       ├── handlers/      # Context-aware request handlers
│       ├── lib/           # SSE helper, validation schemas
│       ├── middleware/     # Session guard, error handler
│       ├── routes/        # Hono router wiring (no logic)
│       ├── services/      # Pure business logic (assessment, audio, r2…)
│       └── types/         # HonoEnv shared type
├── evals/                 # Prompt quality evals (Vitest + promptfoo)
├── drizzle/               # SQL migrations
├── docs/                  # This documentation
└── scripts/               # Smoke-test utilities
```

## Backend layering

The server follows strict layering so each piece is independently testable.

```mermaid
flowchart TD
    R[Route\n/src/server/routes/*.ts\nwires HTTP verbs only]
    H[Handler\n/src/server/handlers/*.ts\nreads context, validates, calls services]
    S[Service\n/src/server/services/*.ts\npure logic, no Hono deps]
    DB[Repository\n/src/server/db/repository.ts\nall DB access]

    R --> H --> S --> DB
```

**Rule:** services have zero knowledge of Hono's `Context`. Handlers have zero SQL. Routes have zero logic. This is enforced in code review and makes unit-testing services straightforward.

## Technology decisions

### Hono (backend framework)
Chosen over Express/Fastify for its first-class TypeScript generics (`Hono<HonoEnv>` types the request context end-to-end), minimal overhead, and built-in SSE streaming via `streamSSE`. The `HonoEnv` generic carries the authenticated user through every handler without casting.

### Cloudflare R2 (file storage)
Recordings can be up to 200 MB. Sending them through the Node.js server would require large memory buffers and would time out on slow connections. Instead:

1. The browser gets a presigned PUT URL directly from R2 (via `/api/upload-url`).
2. The browser uploads the file directly to R2, bypassing the server entirely.
3. The server later streams the file from R2 to disk for ffmpeg, then to the LLM.

R2 is S3-compatible so the standard `@aws-sdk/client-s3` works without changes. It is also significantly cheaper than AWS S3 for egress.

### OpenRouter (LLM routing)
Assessing audio requires multimodal models that can receive an MP3 file as input. The current approved set is Gemini 2.x/3.x and GPT-4o Audio. OpenRouter lets us switch or A/B test models without changing any production code — the model ID is a parameter, not a hardcoded string.

### PostgreSQL + Drizzle ORM
SQL is the right fit: assessments have a fixed schema, users have sessions, and we need joins. Drizzle was chosen because:
- It generates fully-typed queries from the schema, so TypeScript catches column renames at compile time.
- Its migration story (`drizzle-kit generate` → `drizzle-kit migrate`) produces plain SQL files that are easy to audit.
- The test suite runs against a real Docker Postgres instance — no mocking — so schema correctness is verified on every `pnpm test`.

### TanStack Router (frontend routing)
File-based routing with full type safety. The route tree is auto-generated (`routeTree.gen.ts` — do not edit). Navigation to a non-existent route is a compile error. `beforeLoad` guards check the `me` query before rendering protected pages, avoiding flash-of-unauthenticated-content.

### SSE for assessment streaming
Assessments take 20–90 s. Rather than long-polling, the server keeps an HTTP connection open and pushes events as stages complete:

```mermaid
sequenceDiagram
    Browser->>Server: POST /api/assess/r2
    Server-->>Browser: SSE: {stage: "created", assessmentId}
    Server-->>Browser: SSE: {stage: "extracting_audio"}
    Server-->>Browser: SSE: {stage: "assessing"}
    Server-->>Browser: SSE: {stage: "done", result: {...}}
```

The browser invalidates the React Query `['assessments']` cache on `created` (adds the card) and `done` (fills in the result). This gives an optimistic UI without any polling.

### generateObject + Zod schemas
Early versions used `generateText` followed by manual JSON parsing. This failed whenever the model returned an empty string, a markdown-wrapped blob, or slightly malformed JSON. Switching to `generateObject` (AI SDK v6) with Zod schemas moves the reliability guarantee into the SDK: the model is put into JSON mode and the output is validated against the schema before it reaches our code. If validation fails the SDK throws a typed error, not a cryptic `JSON.parse` exception.

### Presigned URL upload flow

```mermaid
sequenceDiagram
    Browser->>Server: GET /api/upload-url?fileName=…&contentType=…&fileSize=…
    Server->>R2: generate presigned PUT URL (15 min)
    Server->>DB: insert upload_intent (objectKey, contentType, fileSize, expiresAt)
    Server-->>Browser: {uploadUrl, objectKey}
    Browser->>R2: PUT file (direct, bypasses server)
    Browser->>Server: POST /api/assess/r2 {objectKey, …}
    Server->>DB: consumeUploadIntent(objectKey) — atomically marks as used
    Server->>R2: GetObject stream → ffmpeg → LLM
    Server->>R2: DeleteObject (finally block — always runs)
```

The `upload_intents` table prevents replay attacks: an `objectKey` can only be consumed once. The presigned URL expires after 15 minutes; the intent record has a matching `expiresAt`.

## Frontend feature structure

```mermaid
graph TD
    App[__root.tsx\nQueryClient + auth guard]
    App --> Login[/login]
    App --> Assessments[/assessments\nAssessmentsDashboard]
    App --> Settings[/settings\nSettingsPage]

    Assessments --> Cards[AssessmentCard × n]
    Assessments --> Detail[AssessmentDetail sheet]
    Assessments --> NewDialog[NewAssessmentDialog]

    NewDialog --> Upload[R2 upload flow]
    NewDialog --> Grain[GrainRecordingPicker]
    NewDialog --> Pipeline[Pipeline selector\nsingle vs dual]
```

## Authentication flow

```mermaid
sequenceDiagram
    Browser->>Server: GET /api/auth/google (no code param)
    Server->>Browser: set oauth_state cookie, redirect to Google
    Browser->>Google: OAuth consent
    Google->>Server: GET /api/auth/google?code=…&state=…
    Server->>Google: POST token exchange
    Server->>Google: GET userinfo
    Server->>DB: upsert user
    Server->>DB: insert session (30-day expiry)
    Server->>Browser: set fluency_session cookie, redirect to /
    note over Browser,Server: All subsequent /api/* requests carry the cookie
```
