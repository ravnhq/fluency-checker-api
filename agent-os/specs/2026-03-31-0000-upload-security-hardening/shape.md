# Upload Flow Security Hardening — Shaping Notes

## Scope

Harden the `/upload-url` → `/assess` pipeline against:

- Presigned URL abuse (any user can call `/assess` with any objectKey)
- Path traversal via unsanitized `fileName` query param
- Bucket spam / LLM cost abuse (no rate limiting)
- Overly long presigned URL lifetime (1 hour)
- Silent runtime crashes from missing env vars

## Decisions

- **Upload intent table**: Track every issued presigned URL server-side (`upload_intents`). `/assess` must consume the intent; double-calling → 403.
- **Ownership via DB + key prefix**: Embed `userId` in the R2 key (`recordings/${userId}/...`) AND verify ownership via `consumeUploadIntent`. Defense in depth.
- **fileName sanitization**: Strip path separators and control chars, allowlist `[a-zA-Z0-9._-]`, truncate. Server generates the safe display name; clients can't inject arbitrary key components.
- **Rate limiting**: `hono-rate-limiter` package (user chose this over in-memory). 10 requests/minute per user on `/upload-url`.
- **Expiry**: 15 minutes (was 1 hour). Stored in `upload_intents.expiresAt` and enforced at assess time.
- **Env validation**: Fail fast at startup with a clear message listing missing vars.

## Context

- **Visuals:** None
- **References:** `src/server/handlers/upload.ts`, `src/server/services/r2.ts`, `src/server/handlers/assess.ts`, `src/server/config/env.ts`
- **Product alignment:** N/A

## Standards Applied

- Fail fast on missing config rather than propagating empty strings to downstream services
- Atomic DB operations for intent consumption (UPDATE ... RETURNING) to prevent race conditions
