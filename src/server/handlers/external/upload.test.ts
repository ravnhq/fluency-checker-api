import { describe, it, expect, vi, afterEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { handleExternalUploadUrl } from './upload'

vi.mock('../../services/gcs', () => ({
  createUploadUrl: vi
    .fn()
    .mockResolvedValue('https://storage.example.com/presigned-url'),
}))

vi.mock('../../db/external-repository', () => ({
  createExternalUploadIntent: vi.fn().mockResolvedValue(undefined),
}))

function makeApp() {
  const app = new Hono()
  app.get('/upload-url', handleExternalUploadUrl)
  app.onError((err, c) => {
    if (err instanceof HTTPException)
      return c.json({ error: err.message }, err.status)
    return c.json({ error: 'Internal server error' }, 500)
  })
  return app
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('GET /upload-url (external)', () => {
  it('returns 200 with uploadUrl, objectKey, and expiresAt for valid params', async () => {
    const app = makeApp()
    const res = await app.request(
      '/upload-url?fileName=recording.mp3&contentType=audio/mpeg&fileSize=1048576',
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(typeof body.uploadUrl).toBe('string')
    expect(typeof body.objectKey).toBe('string')
    expect(typeof body.expiresAt).toBe('string')
    expect(body.objectKey).toContain('recordings/external/')
    expect(body.objectKey).toContain('recording.mp3')
  })

  it('accepts an optional externalReferenceId without affecting the response shape', async () => {
    const app = makeApp()
    const res = await app.request(
      '/upload-url?fileName=recording.mp3&contentType=audio/mpeg&fileSize=1000&externalReferenceId=employee:42',
    )
    expect(res.status).toBe(200)
  })

  it('returns 400 when fileName is missing', async () => {
    const app = makeApp()
    const res = await app.request(
      '/upload-url?contentType=audio/mpeg&fileSize=1000',
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 for an invalid contentType', async () => {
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
      `/upload-url?fileName=big.mp3&contentType=audio/mpeg&fileSize=${MAX}`,
    )
    expect(res.status).toBe(400)
  })
})
