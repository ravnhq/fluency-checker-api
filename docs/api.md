# API Reference

Base URL in development: `http://localhost:8082` (or via Vite proxy at `http://localhost:8081/api/…`)

All protected endpoints require a valid `fluency_session` cookie. Unauthenticated requests receive `401 {"error":"Unauthorized"}`.

---

## Authentication

### `GET /api/auth/google`
Initiates Google OAuth or handles the callback.

- **No `code` param** → sets `oauth_state` cookie, redirects to Google consent screen.
- **`code` param present** → validates state, exchanges code for tokens, upserts user, creates 30-day session, redirects to `/`.

### `POST /api/auth/logout`
Deletes the session from the database and clears the `fluency_session` cookie.

---

## User

### `GET /api/me`
Returns the authenticated user's profile.

```json
{ "id": "…", "email": "…", "name": "…", "avatarUrl": "…" }
```

---

## Upload

### `GET /api/upload-url`
Returns a presigned R2 PUT URL for direct browser-to-storage upload. Rate-limited to 10 requests per user per minute.

**Query params:** `fileName`, `contentType`, `fileSize`

```json
{ "uploadUrl": "https://…r2.cloudflarestorage.com/…", "objectKey": "uploads/<userId>/<uuid>.<ext>" }
```

Side effect: inserts an `upload_intent` row (expires in 15 min).

---

## Assessments

### `POST /api/assess/r2`
Start an assessment from a file already uploaded to R2.

```json
{
  "objectKey": "uploads/…/recording.mp4",
  "originalFileName": "interview.mp4",
  "transcript": "…",
  "model": "google/gemini-2.5-flash",
  "candidateName": "Maria Santos",
  "pipeline": "dual",
  "debug": false
}
```

**Response:** `text/event-stream` (SSE)

```
data: {"stage":"created","assessmentId":"<uuid>"}
data: {"stage":"extracting_audio"}
data: {"stage":"assessing"}
data: {"stage":"done","assessmentId":"…","result":{…}}
```

or on error:
```
data: {"error":"<sanitised message>"}
```

### `POST /api/assess/grain`
Start an assessment from a Grain recording.

```json
{
  "grainRecordingId": "rec_…",
  "model": "google/gemini-2.5-flash",
  "candidateName": "Pedro Guimaraes",
  "pipeline": "dual",
  "debug": false
}
```

**Response:** same SSE stream as `/api/assess/r2`.

### `POST /api/assess/multipart` *(legacy)*
Accepts `multipart/form-data` with fields: `file`, `transcript`, `model`, `candidateName`, `debug`. For direct file posts; production uses the R2 path.

---

### `GET /api/assessments`
List assessments for the authenticated user.

**Query params:** `limit` (default 50), `offset` (default 0), `status`, `candidateName`

```json
{
  "data": [
    {
      "id": "…",
      "candidateName": "Maria Santos",
      "provider": "openrouter",
      "model": "google/gemini-2.5-flash",
      "status": "completed",
      "createdAt": "2026-04-22T14:00:00.000Z",
      "recording": { "fileName": "interview.mp4", "hasTranscript": true },
      "result": {
        "overallLevel": "B2",
        "confidence": "low",
        "scores": {
          "vocabulary": { "level": "B2", "score": 65, "summary": "…" },
          "grammar":    { "level": "B1", "score": 55, "summary": "…" }
        },
        "summary": "…"
      }
    }
  ],
  "total": 42
}
```

### `GET /api/assessments/:id`
Single assessment by ID. Returns 404 if not found or belongs to another user.

### `DELETE /api/assessments/:id`
Delete an assessment. Returns `{ "ok": true }` or 404.

---

## Models

### `GET /api/models`
Returns available models from OpenRouter, filtered to audio-capable prefixes, cached for 1 hour.

```json
{
  "models": [
    { "id": "google/gemini-2.5-flash", "name": "Gemini 2.5 Flash" }
  ]
}
```

**Allowed prefixes** (must support audio input):
- `google/gemini-2.0-flash`
- `google/gemini-2.5-flash`
- `google/gemini-2.5-pro`
- `google/gemini-3`
- `openai/gpt-4o-audio`
- `openai/gpt-audio`

---

## Grain integration

### `POST /api/grain/recordings`
Lists Grain recordings. Proxies to the Grain API with the user's stored token.

**Body:**
```json
{
  "cursor": "optional_pagination_cursor",
  "filter": { "title_search": "optional" },
  "include": { "participants": true }
}
```

### `GET /api/grain/recordings/:id/transcript`
Returns the transcript text for a recording.

### `GET /api/grain/recordings/:id/analysis`
Returns speaker participation stats (% of speaking time) parsed from the transcript.

---

## Settings

### `GET /api/settings`
Returns the user's settings as a key-value object.

```json
{ "grain_api_token": "…", "grain_enabled": "true" }
```

### `PUT /api/settings`
Upserts one or more settings.

```json
{ "grain_api_token": "gr_…" }
```

### `POST /api/settings/verify-grain`
Tests the stored Grain token by making a real API call. Returns `{ "ok": true }` or an error.

---

## Health

### `GET /api/health`
Public endpoint. Returns `{ "ok": true }`. Used by load balancer health checks.

---

## AssessmentResult shape

The `result` field on a completed assessment:

```typescript
interface AssessmentResult {
  overallLevel: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
  confidence:   'high' | 'medium' | 'low'
  scores: {
    vocabulary:      DimensionScore
    grammar:         DimensionScore
    fluency:         DimensionScore
    coherence:       DimensionScore
    pronunciation:   DimensionScore
    accent:          DimensionScore
    interaction:     DimensionScore
    pragmatics:      DimensionScore
    taskAchievement: DimensionScore
  }
  summary: string
}

interface DimensionScore {
  level:   'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
  score:   number   // 0–100, must fall within level band
  summary: string   // evidence-based, includes quotes
}
```

**Score bands:** A1 5–19 · A2 20–39 · B1 40–59 · B2 60–74 · C1 75–89 · C2 90–100
