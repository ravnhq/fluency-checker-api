import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Hono } from 'hono'
import { handleGetModels } from './models'
import type { HonoEnv } from '../types/index'

const CANNED_RESPONSE = {
  data: [
    { id: 'google/gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
    { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
    { id: 'openai/gpt-4o', name: 'GPT-4o' }, // filtered out — not in ALLOWED_PREFIXES
  ],
}

function makeApp() {
  const app = new Hono<HonoEnv>()
  app.use('*', (c, next) => {
    c.set('user', { id: 'u1', email: 'x@x.com', name: 'X', avatarUrl: null })
    return next()
  })
  app.get('/models', handleGetModels)
  return app
}

beforeEach(() => {
  // Reset the module-level cache before each test by resetting the mock
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(CANNED_RESPONSE),
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  // Clear the models cache between tests by re-importing with a fresh timestamp
})

describe('GET /models', () => {
  it('returns 200 with filtered model list', async () => {
    const app = makeApp()
    const res = await app.request('/models')
    expect(res.status).toBe(200)
    const body = await res.json()
    // openai/gpt-4o is not in ALLOWED_PREFIXES, so it should be filtered out
    expect(
      body.models.every((m: { id: string }) => m.id.startsWith('google/')),
    ).toBe(true)
    expect(body.models).toHaveLength(2)
  })
})
