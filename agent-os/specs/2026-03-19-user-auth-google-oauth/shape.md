# Shape: Google OAuth + Sessions

## Auth Flow

1. User visits app → no session cookie → redirect to `/login`
2. User clicks "Sign in with Google" → `window.location.href = '/api/auth/google'`
3. Browser follows redirect to Google consent screen
4. Google redirects to `/api/auth/google/callback?code=...&state=...`
5. Server exchanges code for tokens, reads user profile
6. Server upserts `users` row, creates `sessions` row
7. Server sets `fluency_session` HTTP-only cookie, redirects to `/`
8. Frontend `GET /api/me` returns user → AppShell renders

## Logout Flow

1. User clicks "Log out" in UserMenu
2. Frontend `POST /api/auth/logout`
3. Server deletes session from DB, clears cookie
4. Frontend sets `['me']` query to null, navigates to `/login`

## Data Isolation

All queries on `assessments` and `settings` include `userId` in the WHERE clause.
Cross-user access is prevented at the repository layer.
