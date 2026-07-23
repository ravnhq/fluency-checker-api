import { describe, it, expect, vi, afterEach } from 'vitest'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  handleExternalAssessCreate,
  handleExternalAssessGet,
} from './assessments'
import {
  consumeExternalUploadIntent,
  insertExternalAssessment,
  getExternalAssessment,
} from '../../db/external-repository'
import { enqueueExternalProcessing } from '../../services/external-queue'

vi.mock('../../db/external-repository', () => ({
  consumeExternalUploadIntent: vi.fn(),
  insertExternalAssessment: vi.fn().mockResolvedValue(undefined),
  getExternalAssessment: vi.fn(),
}))

vi.mock('../../services/external-queue', () => ({
  enqueueExternalProcessing: vi.fn(),
}))

function makeApp() {
  const app = new Hono()
  app.post('/assessments', handleExternalAssessCreate)
  app.get('/assessments/:id', handleExternalAssessGet)
  app.onError((err, c) => {
    if (err instanceof HTTPException)
      return c.json({ error: err.message }, err.status)
    return c.json({ error: 'Internal server error' }, 500)
  })
  return app
}

const validBody = {
  objectKey: 'recordings/external/uuid/recording.mp3',
  originalFileName: 'recording.mp3',
  transcript: 'Hello, this is a test transcript.',
  model: 'google/gemini-2.0-flash',
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('POST /assessments (external)', () => {
  it('returns 202 with a queued jobId when the upload intent is valid', async () => {
    vi.mocked(consumeExternalUploadIntent).mockResolvedValue({
      contentType: 'audio/mpeg',
      fileSize: 1024,
    })

    const app = makeApp()
    const res = await app.request('/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    })

    expect(res.status).toBe(202)
    const body = await res.json()
    expect(body.status).toBe('queued')
    expect(typeof body.jobId).toBe('string')
    expect(insertExternalAssessment).toHaveBeenCalledOnce()
    expect(enqueueExternalProcessing).toHaveBeenCalledOnce()
  })

  it('returns 403 when the upload intent is missing, expired, or already used', async () => {
    vi.mocked(consumeExternalUploadIntent).mockResolvedValue(null)

    const app = makeApp()
    const res = await app.request('/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    })

    expect(res.status).toBe(403)
    expect(enqueueExternalProcessing).not.toHaveBeenCalled()
  })

  it('returns 400 for an unsupported model', async () => {
    const app = makeApp()
    const res = await app.request('/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validBody, model: 'anthropic/claude-3-opus' }),
    })

    expect(res.status).toBe(400)
    expect(consumeExternalUploadIntent).not.toHaveBeenCalled()
  })

  it('returns 400 when objectKey is missing', async () => {
    const app = makeApp()
    const res = await app.request('/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validBody, objectKey: '' }),
    })

    expect(res.status).toBe(400)
  })

  it('passes externalReferenceId through to the inserted assessment', async () => {
    vi.mocked(consumeExternalUploadIntent).mockResolvedValue({
      contentType: 'audio/mpeg',
      fileSize: 1024,
    })

    const app = makeApp()
    await app.request('/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...validBody,
        externalReferenceId: 'employee:42',
      }),
    })

    expect(insertExternalAssessment).toHaveBeenCalledWith(
      expect.objectContaining({ externalReferenceId: 'employee:42' }),
    )
  })
})

describe('GET /assessments/:id (external)', () => {
  it('returns the assessment when found', async () => {
    vi.mocked(getExternalAssessment).mockResolvedValue({
      id: 'job-1',
      externalReferenceId: 'employee:42',
      status: 'completed',
      model: 'google/gemini-2.0-flash',
      pipeline: 'dual',
      recordingFileName: 'recording.mp3',
      hasTranscript: true,
      objectKey: 'recordings/external/uuid/recording.mp3',
      resultJson: JSON.stringify({ overallLevel: 'B2' }),
      error: null,
      debugInfo: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    const app = makeApp()
    const res = await app.request('/assessments/job-1')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.jobId).toBe('job-1')
    expect(body.status).toBe('completed')
    expect(body.result).toEqual({ overallLevel: 'B2' })
    // Internal-only — never leaked to external callers (see external-schema.ts).
    expect(body).not.toHaveProperty('debugInfo')
  })

  it('returns 404 when not found', async () => {
    vi.mocked(getExternalAssessment).mockResolvedValue(null)

    const app = makeApp()
    const res = await app.request('/assessments/does-not-exist')
    expect(res.status).toBe(404)
  })
})
