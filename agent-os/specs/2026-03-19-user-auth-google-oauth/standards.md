# Standards: Auth Implementation

## Cookie

- Name: `fluency_session`
- `HttpOnly: true` — not accessible from JS
- `SameSite: Lax` — CSRF protection while allowing top-level nav redirects
- `Path: /`
- `Max-Age: 2592000` (30 days in seconds)

## Session Storage

Sessions are stored in Postgres, not signed JWTs. This enables:

- Instant revocation on logout
- No secret key rotation needed for session invalidation

## Password/Secret Handling

- `GOOGLE_CLIENT_SECRET` must never be logged or returned in API responses
- Session IDs are generated with `crypto.randomUUID()` (128-bit random)

## Middleware Order

Auth routes must be mounted BEFORE the session guard middleware to allow unauthenticated access to `/api/auth/*`.
