import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { cleanDb, seedUser } from '../test/helpers'
import { createUploadIntent } from '../db/repository'
import { handleAssessR2 } from './assess-r2'
import type { HonoEnv } from '../types/index'

vi.mock('../services/r2', () => ({
  getObjectStream: vi.fn(),
  createUploadUrl: vi.fn(),
  headObject: vi.fn(),
  putObject: vi.fn(),
}))

vi.mock('../services/assessment', () => ({
  runR2Assessment: vi.fn().mockResolvedValue(undefined),
  runMultipartAssessment: vi.fn().mockResolvedValue(undefined),
  runGrainAssessment: vi.fn().mockResolvedValue(undefined),
}))

const DEFAULT_USER = {
  id: 'test-user-1',
  email: 'test@example.com',
  name: 'Test User',
  avatarUrl: null,
}

function makeApp(user = DEFAULT_USER) {
  const app = new Hono<HonoEnv>()
  app.use('*', (c, next) => {
    c.set('user', user)
    return next()
  })
  app.post('/assess/r2', handleAssessR2)
  app.onError((err, c) => {
    if (err instanceof HTTPException)
      return c.json({ error: err.message }, err.status)
    return c.json({ error: 'Internal server error' }, 500)
  })
  return app
}

beforeEach(async () => {
  await cleanDb()
  await seedUser()
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('POST /assess/r2', () => {
  const validR2Body = {
    objectKey: 'recordings/test-user-1/uuid/interview.mp4',
    originalFileName: 'interview.mp4',
    transcript: 'Alice: Hello, tell me about yourself.',
    model: 'google/gemini-2.0-flash',
    candidateName: 'Alice',
  }

  it('returns 403 when objectKey was not issued to the user', async () => {
    const app = makeApp()
    const res = await app.request('/assess/r2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validR2Body),
    })
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/Invalid or expired upload/)
  })

  it('returns 403 when the intent belongs to a different user', async () => {
    const FUTURE = new Date(Date.now() + 900_000).toISOString()
    await seedUser({ id: 'other-user', email: 'other@example.com' })
    await createUploadIntent({
      id: 'intent-1',
      userId: 'other-user',
      objectKey: validR2Body.objectKey,
      contentType: 'video/mp4',
      fileSize: 1024,
      expiresAt: FUTURE,
    })

    const app = makeApp()
    const res = await app.request('/assess/r2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validR2Body),
    })
    expect(res.status).toBe(403)
  })

  it('returns 403 when the intent has expired', async () => {
    const PAST = new Date(Date.now() - 1000).toISOString()
    await createUploadIntent({
      id: 'intent-1',
      userId: 'test-user-1',
      objectKey: validR2Body.objectKey,
      contentType: 'video/mp4',
      fileSize: 1024,
      expiresAt: PAST,
    })

    const app = makeApp()
    const res = await app.request('/assess/r2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validR2Body),
    })
    expect(res.status).toBe(403)
  })

  it('returns 400 for an unsupported model', async () => {
    const app = makeApp()
    const res = await app.request('/assess/r2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...validR2Body,
        model: 'anthropic/claude-3-opus',
      }),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Model is not supported/)
  })

  it('returns 400 when objectKey is missing', async () => {
    const app = makeApp()
    const res = await app.request('/assess/r2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validR2Body, objectKey: '' }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when transcript is whitespace-only', async () => {
    const app = makeApp()
    const res = await app.request('/assess/r2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validR2Body, transcript: '   ' }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when originalFileName is missing', async () => {
    const app = makeApp()
    const res = await app.request('/assess/r2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validR2Body, originalFileName: '' }),
    })
    expect(res.status).toBe(400)
  })
})
