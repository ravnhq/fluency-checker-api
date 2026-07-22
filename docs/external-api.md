# External API — English Coordinator Integration

This is the server-to-server API that lets **English Coordinator** ([english-coordinator-1](https://github.com/ravnhq/english-coordinator-1)) submit a candidate recording and get back a full CEFR fluency assessment. It is a completely separate trust boundary from the interactive product's own `/api/*` routes (which use browser cookie sessions) — this tree is guarded by a shared JWT secret instead, and has no concept of end-user identity at all.

**Base URL (deployed):** `https://fluency-checker-external-753365608210.us-central1.run.app`
**Base path:** `/api/v1/external`

---

## Full request flow

```
English Coordinator backend                 fluency-checker-api (this service)
──────────────────────────────                ─────────────────────────────────
1. Mint a short-lived JWT
   (HS256, signed with the
   shared secret)
                                │
2. GET /upload-url  ────────────▶  requireServiceToken verifies the JWT
   (Authorization: Bearer …)       → returns a presigned GCS PUT URL + objectKey
                                │
3. PUT the recording file    ───▶  uploads directly to GCS (browser/EC → GCS,
   directly to that URL             never touches this service's CPU/memory)
                                │
4. POST /assessments ──────────▶  requireServiceToken verifies the JWT again
   { objectKey, transcript,        → consumes the upload intent
     model, pipeline }             → inserts a `queued` row
                                    → enqueues a Cloud Task
                                    → responds 202 immediately
                                │
                                    (async, off the request) ──────────────┐
                                    Cloud Task → POST /internal/process/:id │
                                    (a THIRD trust boundary — OIDC-signed,  │
                                    only Cloud Tasks itself can call it)   │
                                    → extracts audio (ffmpeg, if video)    │
                                    → runs the LLM pipeline (OpenRouter)   │
                                    → writes result, sets status=completed │
                                    ◀─────────────────────────────────────┘
                                │
5. GET /assessments/:id  ──────▶  requireServiceToken verifies the JWT
   (poll every few seconds)        → returns current status + result once done
```

Three independent auth mechanisms exist in this service, each scoped to a different route tree — they never overlap:

| Trust boundary | Route(s) | Mechanism |
|---|---|---|
| Interactive product | `/api/*` (except `/api/auth/*` and `/api/v1/external/*`) | Browser cookie session (`requireSession`) |
| **English Coordinator (this doc)** | `/api/v1/external/*` | Shared-secret JWT (`requireServiceToken`) |
| Internal worker | `/internal/*` | Cloud Tasks OIDC token (`requireCloudTasksAuth`) — not callable by English Coordinator or anyone outside this GCP project |

---

## Authentication

All endpoints under `/api/v1/external/*` except `/health` require:

```
Authorization: Bearer <jwt>
```

- **Algorithm:** HS256, signed with a secret shared out-of-band between English Coordinator and this service (`EXTERNAL_JWT_SECRET_CURRENT`, with an optional `EXTERNAL_JWT_SECRET_NEXT` for rotation — verification tries both).
- **There is no token-issuance endpoint.** English Coordinator's backend self-mints the JWT using the shared secret — this service only verifies.
- **Claims:** none are required by the verifier beyond a valid signature and `exp`/`nbf` (60s clock tolerance). English Coordinator's own minting includes `iss: 'english-coordinator'` and a short expiry (recommend 5–10 minutes) as good practice, but the verifier doesn't check `iss`.
- **Failure response:** `401 {"error": "Unauthorized"}` for a missing/invalid/expired token.

**Implemented on English Coordinator's side** via `AuthService.signExternalAssessmentToken()` + `ExternalAssessmentClientService` (`apps/backend/src/external-assessment/`). The JWT is a **service-to-service credential**, not a per-user token: it's minted server-side, in-process, fresh for every single outbound call (not cached or reused across a flow — signing is cheap local HMAC, no network round-trip). There is intentionally no HTTP route that mints or exposes this token — an earlier dev-only `POST /auth/external-token` endpoint existed for local testing but was removed after a security review flagged it as an unauthenticated token-minting endpoint with a fail-open environment check. Anyone needing a token for local testing should call `signExternalAssessmentToken()` directly via a Nest REPL or a one-off script, not over HTTP.

---

## Endpoints

### `GET /health`

Public — no auth required. Registered before the `requireServiceToken` guard.

**Response `200`:**
```json
{ "ok": true }
```

---

### `GET /upload-url`

Returns a presigned GCS PUT URL for direct upload (client/EC → GCS, never through this service). Rate-limited: 30 requests/minute (whole tree shares one bucket — see note on rate limiting below).

**Query params:**

| Param | Required | Notes |
|---|---|---|
| `fileName` | yes | Original file name; sanitized server-side |
| `contentType` | yes | Must start with `audio/` or `video/` |
| `fileSize` | yes | Bytes, integer, max 200 MB |
| `externalReferenceId` | no | Opaque caller-supplied correlation ID, stored alongside the upload intent |

**Sample request:**
```
GET /api/v1/external/upload-url?fileName=interview.mp4&contentType=video/mp4&fileSize=50346906
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9...
```

**Sample response `200`:**
```json
{
  "uploadUrl": "https://storage.googleapis.com/<bucket>/recordings/external/<uuid>/interview.mp4?X-Goog-Algorithm=...",
  "objectKey": "recordings/external/ca0804bd-5a95-4f78-ae6a-a868d28f4428/interview.mp4",
  "expiresAt": "2026-07-22T15:10:00.000Z"
}
```

Then **PUT the raw file bytes** to `uploadUrl` with a matching `Content-Type` header (the signed URL is bound to the exact content type requested above):

```
PUT <uploadUrl>
Content-Type: video/mp4

<binary file bytes>
```

The upload intent expires in 15 minutes and can only be consumed once.

---

### `POST /assessments`

Creates an assessment job and returns immediately (`202`) — the actual ffmpeg + LLM work happens asynchronously via Cloud Tasks. Rate-limited: 20 requests/minute (this is the endpoint that triggers real OpenRouter cost).

**Body:**

| Field | Required | Notes |
|---|---|---|
| `objectKey` | yes | From the `upload-url` response — must be an unused, unexpired upload intent |
| `originalFileName` | yes | The recording's original file name |
| `transcript` | **no** (default `""`) | See [Recording + transcript requirements](#recording--transcript-requirements) below |
| `model` | yes | Must match one of the allowed OpenRouter model prefixes (`google/gemini-2.5-flash-lite`, `google/gemini-2.5-flash`, `google/gemini-2.5-pro`, etc. — see `GET /api/models` on the interactive product for the live list) |
| `pipeline` | no (default `"dual"`) | `"single"` (one LLM call, all 9 dimensions) or `"dual"` (two parallel calls — audio-only "delivery" + transcript-only "content" — merged; more accurate, recommended) |
| `externalReferenceId` | no | Opaque caller-supplied correlation ID |

**Sample request:**
```json
POST /api/v1/external/assessments
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9...
Content-Type: application/json

{
  "objectKey": "recordings/external/ca0804bd-5a95-4f78-ae6a-a868d28f4428/interview.mp4",
  "originalFileName": "interview.mp4",
  "transcript": "**[01:18]** **Candidate:** Hello, thanks for having me...",
  "model": "google/gemini-2.5-flash-lite",
  "pipeline": "dual",
  "externalReferenceId": "candidate-4821"
}
```

**Sample response `202`:**
```json
{ "jobId": "3fa2e99e-4485-4fd5-8654-60edc9f645d6", "status": "queued" }
```

**Error responses:**
- `400` — invalid body (bad model, missing required field, etc.)
- `403` — `{"error": "Invalid or expired upload — request a new upload URL"}` (objectKey already consumed, expired, or never issued)

---

### `GET /assessments/:id`

Poll this until `status` is `completed` or `failed`. Rate-limited: 120 requests/minute.

**Status values:** `queued` → `processing_audio` → `processing_assessment` → `completed` | `failed`

**Sample request:**
```
GET /api/v1/external/assessments/3fa2e99e-4485-4fd5-8654-60edc9f645d6
Authorization: Bearer eyJhbGciOiJIUzI1NiJ9...
```

**Sample response `200` (in progress):**
```json
{
  "jobId": "3fa2e99e-4485-4fd5-8654-60edc9f645d6",
  "status": "processing_assessment",
  "result": null
}
```

**Sample response `200` (completed)** — real output from a live smoke test:
```json
{
  "jobId": "3fa2e99e-4485-4fd5-8654-60edc9f645d6",
  "status": "completed",
  "result": {
    "overallLevel": "B2",
    "confidence": "low",
    "summary": "The candidate exhibits a strong B2 level of oral delivery...",
    "scores": {
      "pronunciation": { "level": "B2", "score": 72, "summary": "..." },
      "fluency":       { "level": "B2", "score": 70, "summary": "..." },
      "accent":        { "level": "B2", "score": 68, "summary": "..." },
      "interaction":   { "level": "B2", "score": 65, "summary": "..." },
      "vocabulary":    { "level": "B1", "score": 45, "summary": "..." },
      "grammar":       { "level": "B1", "score": 48, "summary": "..." },
      "coherence":     { "level": "B2", "score": 62, "summary": "..." },
      "pragmatics":    { "level": "B2", "score": 65, "summary": "..." },
      "taskAchievement": { "level": "B2", "score": 68, "summary": "..." }
    },
    "mistakes": [
      {
        "type": "Filler",
        "said": "So, so it's, uh, like, it's, uh, good to know each other",
        "fix": "So, it's good to know each other",
        "tip": "Practice pausing silently between phrases to give yourself time to think, rather than using filler words.",
        "timeSec": 69.8,
        "severity": "moderate"
      },
      {
        "type": "Agreement",
        "said": "documents that I are updates",
        "fix": "documents that I am updating",
        "tip": "Ensure the verb agrees in number with its subject; 'I' takes 'am'.",
        "timeSec": 244,
        "severity": "moderate"
      }
    ]
  }
}
```

`mistakes[].type` is one of: `Verb tense`, `Preposition`, `Article`, `Word choice`, `Agreement`, `False friend`, `Filler`, `Pronunciation`. `severity` is `minor` | `moderate` | `major`. `timeSec` is the offset into the recording, for jump-to-time UI.

**Sample response `200` (failed):**
```json
{
  "jobId": "3fa2e99e-4485-4fd5-8654-60edc9f645d6",
  "status": "failed",
  "result": null,
  "error": "Assessment failed — please try again or contact support."
}
```

**`404`** if `jobId` doesn't exist.

---

## Recording + transcript requirements

- **The recording (audio or video file) is always required.** There is no text-only assessment path — every job needs a real `objectKey` from a completed upload.
- **The transcript is optional** (defaults to `""` if omitted) — the pipeline still runs on audio alone. But omitting it costs real scoring quality:
  - Content-based dimensions (vocabulary, grammar, coherence, task achievement, pragmatics) rely on the transcript in the `dual` pipeline's "content" call.
  - Most `mistakes[]` types need the transcript — only `Filler` and `Pronunciation` are detected from audio alone. `Verb tense`, `Preposition`, `Article`, `Word choice`, `Agreement`, and `False friend` all require it.
  - Timestamp precision (`mistakes[].timeSec`) is much better when the transcript carries inline `[MM:SS]` markers, since the model anchors mistakes to those rather than estimating from audio.
- **Recommendation:** always send a transcript when one is available (e.g. from Grain). This is an intentional, current limitation — not a bug — but worth knowing when integrating.

---

## Rate limiting

All three protected endpoints are rate-limited by a single shared bucket for the whole tree (there's exactly one trusted caller — English Coordinator — so no per-caller keying exists):

| Endpoint | Limit |
|---|---|
| `GET /upload-url` | 30 / minute |
| `POST /assessments` | 20 / minute |
| `GET /assessments/:id` | 120 / minute |

`429` responses include a message describing which limit was hit.

---

## Errors

All error responses are `{"error": "<message>"}` with an appropriate HTTP status (`400`, `401`, `403`, `404`, `429`, `503`). There is no retry-with-backoff built into this API — callers should implement their own if needed for transient network issues.
