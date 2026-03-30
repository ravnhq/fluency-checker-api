import { describe, it, expect } from 'vitest'
import { Hono } from 'hono'
import { handleGetMe } from './me'
import type { HonoEnv } from '../types/index'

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
  app.get('/me', handleGetMe)
  return app
}

describe('GET /me', () => {
  it('returns 200 with the injected user', async () => {
    const app = makeApp()
    const res = await app.request('/me')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual(DEFAULT_USER)
  })
})
