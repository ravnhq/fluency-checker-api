# Plan: Google OAuth Authentication + Per-User Data Isolation

## Overview

Introduce Google OAuth (server-side code flow), HTTP-only cookie sessions stored in Postgres, and per-user isolation of all existing `assessments` and `settings` data.

## Tasks

1. Install `@hono/oauth-providers`
2. DB schema: add `users`, `sessions`; scope `assessments` and `settings` by `userId`
3. Create `server/lib/types.ts` — `SessionUser`, `HonoEnv`
4. Create `server/lib/session.ts` — session middleware
5. Create `server/routes/auth.ts` — Google OAuth + logout
6. Create `server/routes/me.ts` — `GET /api/me`
7. Update `server/index.ts` — wire auth routes and session middleware
8. Update `server/db/repository.ts` — thread `userId` through all CRUD
9. Update all route handlers to pass `user.id`
10. Frontend: pass `queryClient` to router context
11. Create `src/routes/login.tsx`
12. Update `src/routes/__root.tsx` — real user, logout, conditional AppShell
13. Add `beforeLoad` auth guard to all app routes
14. Update docs and `.env.example`

## Key Decisions

- Session cookie name: `fluency_session`
- Session TTL: 30 days (absolute expiry stored in DB)
- User ID: Google `sub` claim (stable, opaque string)
- Settings table: composite PK `(userId, key)` replaces single `key` PK
- Auth routes registered before session middleware so unauthenticated users can reach them
