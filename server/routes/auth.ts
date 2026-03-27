import { Hono } from 'hono'
import { setCookie, deleteCookie, getCookie } from 'hono/cookie'
import { eq } from 'drizzle-orm'
import { db } from '../db/index'
import { users, sessions } from '../db/schema'

const app = new Hono()

const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days in seconds

// The canonical public URL of the app.
// - Dev:  http://localhost:8081 (Vite dev server, proxies /api/* → 8082)
// - Prod: https://<cloudfront-domain> (set via CORS_ORIGIN env var by Terraform)
const APP_URL = (process.env.CORS_ORIGIN ?? 'http://localhost:8081').replace(
  /\/$/,
  '',
)

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo'

// Must match the URI registered in Google Cloud Console.
const REDIRECT_URI = `${APP_URL}/api/auth/google`

// ─── Google OAuth: initiation + callback on one route ────────────────────────
// Google Cloud Console authorized redirect URI: REDIRECT_URI above.
// - No `code` param → initiation: set state cookie, redirect to Google.
// - `code` param present → callback: validate state, exchange code, create session.
app.get('/google', async (c) => {
  // User cancelled the Google account picker or an error occurred.
  const error = c.req.query('error')
  if (error) {
    return c.redirect(`${APP_URL}/login?error=${encodeURIComponent(error)}`)
  }

  const code = c.req.query('code')

  // ── Callback phase ──────────────────────────────────────────────────────────
  if (code) {
    const returnedState = c.req.query('state')
    const storedState = getCookie(c, 'oauth_state')

    deleteCookie(c, 'oauth_state', { path: '/' })

    if (!returnedState || returnedState !== storedState) {
      return c.redirect(`${APP_URL}/login?error=auth_failed`)
    }

    // Exchange code for tokens
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code',
      }).toString(),
    })

    if (!tokenRes.ok) {
      return c.redirect(`${APP_URL}/login?error=token_exchange_failed`)
    }

    const tokenData = (await tokenRes.json()) as { access_token: string }

    // Fetch user profile
    const profileRes = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })

    if (!profileRes.ok) {
      return c.redirect(`${APP_URL}/login?error=profile_fetch_failed`)
    }

    const profile = (await profileRes.json()) as {
      sub: string
      email: string
      name: string
      picture?: string
    }

    const userId = profile.sub
    const email = profile.email ?? ''
    const name = profile.name ?? email
    const avatarUrl = profile.picture ?? null
    const now = new Date().toISOString()

    await db
      .insert(users)
      .values({ id: userId, email, name, avatarUrl, createdAt: now })
      .onConflictDoUpdate({
        target: users.id,
        set: { email, name, avatarUrl },
      })

    const sessionId = crypto.randomUUID()
    const expiresAt = new Date(
      Date.now() + SESSION_MAX_AGE * 1000,
    ).toISOString()

    await db
      .insert(sessions)
      .values({ id: sessionId, userId, expiresAt, createdAt: now })

    setCookie(c, 'fluency_session', sessionId, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_MAX_AGE,
    })

    return c.redirect(`${APP_URL}/`)
  }

  // ── Initiation phase ────────────────────────────────────────────────────────
  const state = crypto.randomUUID()

  setCookie(c, 'oauth_state', state, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 10, // 10 minutes
  })

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  })

  return c.redirect(`${GOOGLE_AUTH_URL}?${params.toString()}`)
})

// ─── Logout ───────────────────────────────────────────────────────────────────
app.post('/logout', async (c) => {
  const token = getCookie(c, 'fluency_session')

  if (token) {
    await db.delete(sessions).where(eq(sessions.id, token))
  }

  deleteCookie(c, 'fluency_session', { path: '/' })
  return c.json({ ok: true })
})

export default app
