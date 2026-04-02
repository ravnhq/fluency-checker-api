import { describe, it, expect, beforeEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { cleanDb, seedUser } from '../test/helpers'
import {
  handleListAssessments,
  handleGetAssessment,
  handleDeleteAssessment,
} from './assessments'
import { insertAssessment } from '../db/repository'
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
  app.get('/assessments', handleListAssessments)
  app.get('/assessments/:id', handleGetAssessment)
  app.delete('/assessments/:id', handleDeleteAssessment)
  app.onError((err, c) => {
    if (err instanceof HTTPException)
      return c.json({ error: err.message }, err.status)
    return c.json({ error: 'Internal server error' }, 500)
  })
  return app
}

const BASE_ASSESSMENT = {
  id: 'assess-1',
  userId: 'test-user-1',
  candidateName: 'Alice',
  provider: 'openrouter',
  model: 'google/gemini-2.0-flash',
  recordingFileName: 'interview.mp4',
  hasTranscript: true,
}

beforeEach(async () => {
  await cleanDb()
  await seedUser()
})

describe('GET /assessments', () => {
  it('returns empty list when no assessments exist', async () => {
    const app = makeApp()
    const res = await app.request('/assessments')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data).toEqual([])
    expect(body.total).toBe(0)
  })

  it('returns seeded assessments', async () => {
    await insertAssessment(BASE_ASSESSMENT)
    await insertAssessment({
      ...BASE_ASSESSMENT,
      id: 'assess-2',
      candidateName: 'Bob',
    })

    const app = makeApp()
    const res = await app.request('/assessments')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data).toHaveLength(2)
    expect(body.total).toBe(2)
  })
})

describe('GET /assessments/:id', () => {
  it('returns 200 with assessment when it exists', async () => {
    await insertAssessment(BASE_ASSESSMENT)
    const app = makeApp()
    const res = await app.request('/assessments/assess-1')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.candidateName).toBe('Alice')
  })

  it('returns 404 when assessment not found', async () => {
    const app = makeApp()
    const res = await app.request('/assessments/does-not-exist')
    expect(res.status).toBe(404)
  })
})

describe('DELETE /assessments/:id', () => {
  it('returns ok:true when assessment is deleted', async () => {
    await insertAssessment(BASE_ASSESSMENT)
    const app = makeApp()
    const res = await app.request('/assessments/assess-1', { method: 'DELETE' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
  })

  it('returns 404 when assessment not found', async () => {
    const app = makeApp()
    const res = await app.request('/assessments/does-not-exist', {
      method: 'DELETE',
    })
    expect(res.status).toBe(404)
  })
})
