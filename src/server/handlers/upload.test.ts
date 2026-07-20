import { describe, it, expect, vi, afterEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { handleGetUploadUrl } from './upload'
import { sanitizeFileName } from '../lib/filename'
import type { HonoEnv } from '../types/index'

vi.mock('../services/r2', () => ({
  createUploadUrl: vi
    .fn()
    .mockResolvedValue('https://r2.example.com/presigned-url'),
}))

vi.mock('../db/repository', () => ({
  createUploadIntent: vi.fn().mockResolvedValue(undefined),
}))

function makeApp() {
  const app = new Hono<HonoEnv>()
  app.use('*', (c, next) => {
    c.set('user', { id: 'u1', email: 'x@x.com', name: 'X', avatarUrl: null })
    return next()
  })
  app.get('/upload-url', handleGetUploadUrl)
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

describe('sanitizeFileName', () => {
  it('passes through a clean name unchanged', () => {
    expect(sanitizeFileName('interview.mp4')).toBe('interview.mp4')
  })

  it('strips path separators and dots from base', () => {
    expect(sanitizeFileName('../evil.mp4')).toBe('evil.mp4')
    expect(sanitizeFileName('../../etc/passwd')).toBe('etcpasswd')
  })

  it('strips special chars (spaces, semicolons) from base', () => {
    expect(sanitizeFileName('file name;rm -rf.mp3')).toBe('filenamerm-rf.mp3')
  })

  it('truncates a very long base name to 80 chars', () => {
    const long = 'a'.repeat(200) + '.mp4'
    const result = sanitizeFileName(long)
    expect(result.length).toBeLessThanOrEqual(84) // 80 base + dot + 3 ext
    expect(result.endsWith('.mp4')).toBe(true)
  })

  it('falls back to "file" when base is empty after stripping', () => {
    expect(sanitizeFileName('...')).toBe('file')
  })

  it('lowercases the extension', () => {
    expect(sanitizeFileName('Interview.MP4')).toBe('Interview.mp4')
  })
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
    // Key embeds userId and sanitized filename
    expect(body.objectKey).toContain('u1')
    expect(body.objectKey).toContain('interview.mp4')
  })

  it('objectKey does not contain path traversal from fileName', async () => {
    const app = makeApp()
    const res = await app.request(
      '/upload-url?fileName=../evil.mp4&contentType=video/mp4&fileSize=1000',
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.objectKey).not.toContain('../')
  })

  it('returns 400 when fileName is missing', async () => {
    const app = makeApp()
    const res = await app.request(
      '/upload-url?contentType=video/mp4&fileSize=1000',
    )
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
