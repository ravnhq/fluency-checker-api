import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { handleGetUploadUrl } from './upload'
import type { HonoEnv } from '../types/index'

function makeApp() {
  const app = new Hono<HonoEnv>()
  app.use('*', (c, next) => {
    c.set('user', { id: 'u1', email: 'x@x.com', name: 'X', avatarUrl: null })
    return next()
  })
  app.get('/upload-url', handleGetUploadUrl)
  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
    return c.json({ error: 'Internal server error' }, 500)
  })
  return app
}

beforeEach(() => {
  // Stub createUploadUrl via global fetch (presigner hits S3 endpoint)
  vi.mock('../services/r2', () => ({
    createUploadUrl: vi.fn().mockResolvedValue('https://r2.example.com/presigned-url'),
  }))
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('GET /upload-url', () => {
  it('returns 200 with uploadUrl and objectKey for valid params', async () => {
    const app = makeApp()
    const res = await app.request(
      '/upload-url?fileName=interview.mp4&contentType=video/mp4&fileSize=1048576',
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(typeof body.uploadUrl).toBe('string')
    expect(typeof body.objectKey).toBe('string')
    expect(body.objectKey).toContain('interview.mp4')
  })

  it('returns 400 when fileName is missing', async () => {
    const app = makeApp()
    const res = await app.request('/upload-url?contentType=video/mp4&fileSize=1000')
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid contentType', async () => {
    const app = makeApp()
    const res = await app.request(
      '/upload-url?fileName=doc.pdf&contentType=application/pdf&fileSize=1000',
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 when fileSize exceeds 200 MB', async () => {
    const MAX = 200 * 1024 * 1024 + 1
    const app = makeApp()
    const res = await app.request(
      `/upload-url?fileName=big.mp4&contentType=video/mp4&fileSize=${MAX}`,
    )
    expect(res.status).toBe(400)
  })
})
