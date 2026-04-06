import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { cleanDb, seedUser } from '../test/helpers'
import { handleAssessGrain } from './assess-grain'
import type { HonoEnv } from '../types/index'

import { getGrainToken } from '../services/grain'

vi.mock('../services/grain', () => ({
  getGrainToken: vi.fn(),
  GRAIN_API_BASE: 'https://api.grain.com/_/public-api/v1',
  GRAIN_API_VERSION: '2024-01-01',
}))

vi.mock('../services/assessment', () => ({
  runR2Assessment: vi.fn().mockResolvedValue(undefined),
  runMultipartAssessment: vi.fn().mockResolvedValue(undefined),
  runGrainAssessment: vi.fn().mockResolvedValue(undefined),
}))
const mockedGetGrainToken = vi.mocked(getGrainToken)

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
  app.post('/assess/grain', handleAssessGrain)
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

describe('POST /assess/grain', () => {
  const validBody = {
    grainRecordingId: 'grain-abc-123',
    model: 'google/gemini-2.0-flash',
    candidateName: 'Alice',
  }

  it('returns 400 when Grain token is not configured', async () => {
    mockedGetGrainToken.mockResolvedValue(null)
    const app = makeApp()
    const res = await app.request('/assess/grain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Grain is not configured/)
  })

  it('returns 400 for an unsupported model', async () => {
    mockedGetGrainToken.mockResolvedValue(null)
    const app = makeApp()
    const res = await app.request('/assess/grain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validBody, model: 'anthropic/claude-3-opus' }),
    })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Model is not supported/)
  })
})
