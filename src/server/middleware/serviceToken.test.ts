import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { Hono } from 'hono'
import { SignJWT } from 'jose'
import { requireServiceToken } from './serviceToken'

const CURRENT_SECRET = 'test-current-secret-value'
const NEXT_SECRET = 'test-next-secret-value'

const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  saved.EXTERNAL_JWT_SECRET_CURRENT = process.env.EXTERNAL_JWT_SECRET_CURRENT
  saved.EXTERNAL_JWT_SECRET_NEXT = process.env.EXTERNAL_JWT_SECRET_NEXT
  process.env.EXTERNAL_JWT_SECRET_CURRENT = CURRENT_SECRET
  delete process.env.EXTERNAL_JWT_SECRET_NEXT
})

afterEach(() => {
  for (const key of [
    'EXTERNAL_JWT_SECRET_CURRENT',
    'EXTERNAL_JWT_SECRET_NEXT',
  ]) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

function makeApp() {
  const app = new Hono()
  app.use('*', requireServiceToken)
  app.get('/protected', (c) => c.json({ ok: true }))
  return app
}

async function sign(
  secret: string,
  expiresIn: string | number = '10m',
  issuedAt?: number,
) {
  const key = new TextEncoder().encode(secret)
  const jwt = new SignJWT({ iss: 'english-coordinator' }).setProtectedHeader({
    alg: 'HS256',
  })
  if (issuedAt !== undefined) jwt.setIssuedAt(issuedAt)
  else jwt.setIssuedAt()
  return jwt.setExpirationTime(expiresIn).sign(key)
}

describe('requireServiceToken', () => {
  it('accepts a valid token signed with the current secret', async () => {
    const token = await sign(CURRENT_SECRET)
    const app = makeApp()
    const res = await app.request('/protected', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(200)
  })

  it('rejects a missing Authorization header', async () => {
    const app = makeApp()
    const res = await app.request('/protected')
    expect(res.status).toBe(401)
  })

  it('rejects a header without the Bearer scheme', async () => {
    const token = await sign(CURRENT_SECRET)
    const app = makeApp()
    const res = await app.request('/protected', {
      headers: { Authorization: token },
    })
    expect(res.status).toBe(401)
  })

  it('rejects a token signed with the wrong secret', async () => {
    const token = await sign('some-other-secret')
    const app = makeApp()
    const res = await app.request('/protected', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(401)
  })

  it('rejects an expired token', async () => {
    const now = Math.floor(Date.now() / 1000)
    const token = await sign(CURRENT_SECRET, now - 120, now - 700) // issued 700s ago, expired 120s ago
    const app = makeApp()
    const res = await app.request('/protected', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(401)
  })

  it('rejects a malformed token', async () => {
    const app = makeApp()
    const res = await app.request('/protected', {
      headers: { Authorization: 'Bearer not-a-jwt' },
    })
    expect(res.status).toBe(401)
  })

  it('accepts a token signed with the next secret during rotation', async () => {
    process.env.EXTERNAL_JWT_SECRET_NEXT = NEXT_SECRET
    const token = await sign(NEXT_SECRET)
    const app = makeApp()
    const res = await app.request('/protected', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(200)
  })

  it('rejects tokens once neither secret matches', async () => {
    process.env.EXTERNAL_JWT_SECRET_NEXT = NEXT_SECRET
    const token = await sign('a-retired-secret')
    const app = makeApp()
    const res = await app.request('/protected', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(401)
  })
})
