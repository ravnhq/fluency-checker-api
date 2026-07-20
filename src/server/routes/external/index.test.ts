import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SignJWT } from 'jose'
import type { Context } from 'hono'
import externalRoute from './index'

vi.mock('../../handlers/external/upload', () => ({
  handleExternalUploadUrl: (c: Context) => c.json({ handled: 'upload' }),
}))

vi.mock('../../handlers/external/assessments', () => ({
  handleExternalAssessCreate: (c: Context) =>
    c.json({ handled: 'assess-create' }),
  handleExternalAssessGet: (c: Context) => c.json({ handled: 'assess-get' }),
}))

const SECRET = 'test-external-route-secret'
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

describe('external route tree', () => {
  it('GET /health is public — no token required', async () => {
    const res = await externalRoute.request('/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('GET /upload-url requires a valid service token', async () => {
    const unauthed = await externalRoute.request('/upload-url')
    expect(unauthed.status).toBe(401)

    const token = await validToken()
    const authed = await externalRoute.request('/upload-url', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(authed.status).toBe(200)
  })

  it('POST /assessments requires a valid service token', async () => {
    const unauthed = await externalRoute.request('/assessments', {
      method: 'POST',
    })
    expect(unauthed.status).toBe(401)

    const token = await validToken()
    const authed = await externalRoute.request('/assessments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(authed.status).toBe(200)
  })

  it('GET /assessments/:id requires a valid service token', async () => {
    const unauthed = await externalRoute.request('/assessments/job-1')
    expect(unauthed.status).toBe(401)

    const token = await validToken()
    const authed = await externalRoute.request('/assessments/job-1', {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(authed.status).toBe(200)
  })
})
