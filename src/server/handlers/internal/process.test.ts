import { describe, it, expect, vi, afterEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { handleInternalProcess } from './process'
import { runExternalAssessment } from '../../services/external-assessment'

vi.mock('../../services/external-assessment', () => ({
  runExternalAssessment: vi.fn().mockResolvedValue(undefined),
}))

function makeApp() {
  const app = new Hono()
  app.post('/process/:id', handleInternalProcess)
  app.onError((err, c) => {
    if (err instanceof HTTPException)
      return c.json({ error: err.message }, err.status)
    return c.json({ error: 'Internal server error' }, 500)
  })
  return app
}

const validPayload = {
  jobId: 'job-1',
  objectKey: 'recordings/external/job-1/recording.mp3',
  contentType: 'audio/mpeg',
  transcript: 'Hello, this is a test.',
  model: 'google/gemini-2.5-flash-lite',
  pipeline: 'single' as const,
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('POST /internal/process/:id', () => {
  it('runs the assessment and returns ok for a valid payload', async () => {
    const app = makeApp()
    const res = await app.request('/process/job-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(runExternalAssessment).toHaveBeenCalledWith(validPayload)
  })

  it('returns 400 for an invalid pipeline value', async () => {
    const app = makeApp()
    const res = await app.request('/process/job-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validPayload, pipeline: 'triple' }),
    })
    expect(res.status).toBe(400)
    expect(runExternalAssessment).not.toHaveBeenCalled()
  })

  it('returns 400 when a required field is missing', async () => {
    const app = makeApp()
    const { objectKey: _objectKey, ...rest } = validPayload
    const res = await app.request('/process/job-1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rest),
    })
    expect(res.status).toBe(400)
  })
})
