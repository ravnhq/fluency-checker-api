import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SignJWT } from 'jose'
import type { Context } from 'hono'

// Separate test file (not routes/external/index.test.ts) so this rate-limit
// counter doesn't share state with the auth-gating tests there — the
// external tree's rate limiter is keyed by a constant, not per-request, so
// every request against one imported `externalRoute` instance counts
// against the same bucket.

vi.mock('../../handlers/external/upload', () => ({
  handleExternalUploadUrl: (c: Context) => c.json({ handled: 'upload' }),
}))

vi.mock('../../handlers/external/assessments', () => ({
  handleExternalAssessCreate: (c: Context) =>
    c.json({ handled: 'assess-create' }),
  handleExternalAssessGet: (c: Context) => c.json({ handled: 'assess-get' }),
}))

const SECRET = 'test-rate-limit-secret'
const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  saved.EXTERNAL_JWT_SECRET_CURRENT = process.env.EXTERNAL_JWT_SECRET_CURRENT
  process.env.EXTERNAL_JWT_SECRET_CURRENT = SECRET
})

afterEach(() => {
  if (saved.EXTERNAL_JWT_SECRET_CURRENT === undefined) {
    delete process.env.EXTERNAL_JWT_SECRET_CURRENT
  } else {
    process.env.EXTERNAL_JWT_SECRET_CURRENT = saved.EXTERNAL_JWT_SECRET_CURRENT
  }
  vi.clearAllMocks()
})

async function validToken() {
  const key = new TextEncoder().encode(SECRET)
  return new SignJWT({ iss: 'english-coordinator' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(key)
}

describe('external route rate limiting', () => {
  it('returns 429 once POST /assessments exceeds its per-minute limit', async () => {
    const { default: externalRoute } = await import('./index')
    const token = await validToken()
    const authHeader = { Authorization: `Bearer ${token}` }

    let lastStatus = 0
    for (let i = 0; i < 21; i++) {
      const res = await externalRoute.request('/assessments', {
        method: 'POST',
        headers: authHeader,
      })
      lastStatus = res.status
    }

    expect(lastStatus).toBe(429)
  })

  it('returns 429 once GET /upload-url exceeds its per-minute limit', async () => {
    vi.resetModules()
    const { default: externalRoute } = await import('./index')
    const token = await validToken()
    const authHeader = { Authorization: `Bearer ${token}` }

    let lastStatus = 0
    for (let i = 0; i < 31; i++) {
      const res = await externalRoute.request('/upload-url', {
        headers: authHeader,
      })
      lastStatus = res.status
    }

    expect(lastStatus).toBe(429)
  })
})
