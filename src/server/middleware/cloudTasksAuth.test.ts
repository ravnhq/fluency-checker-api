import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Hono } from 'hono'

const verifyIdToken = vi.fn()

vi.mock('google-auth-library', () => ({
  OAuth2Client: vi.fn().mockImplementation(() => ({ verifyIdToken })),
}))

const ENV_KEYS = [
  'CLOUD_TASKS_QUEUE',
  'CLOUD_TASKS_PROJECT_ID',
  'CLOUD_TASKS_LOCATION',
  'CLOUD_TASKS_INTERNAL_BASE_URL',
  'CLOUD_TASKS_SERVICE_ACCOUNT_EMAIL',
]
const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key]
  process.env.CLOUD_TASKS_QUEUE = 'external-assess'
  process.env.CLOUD_TASKS_PROJECT_ID = 'fluency-checker-local'
  process.env.CLOUD_TASKS_LOCATION = 'us-central1'
  process.env.CLOUD_TASKS_INTERNAL_BASE_URL = 'https://fluency.example.run.app'
  process.env.CLOUD_TASKS_SERVICE_ACCOUNT_EMAIL =
    'tasks-invoker@fluency-checker-local.iam.gserviceaccount.com'
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  vi.clearAllMocks()
})

async function makeApp() {
  const { requireCloudTasksAuth } = await import('./cloudTasksAuth')
  const app = new Hono()
  app.use('/process/:id', requireCloudTasksAuth)
  app.post('/process/:id', (c) => c.json({ ok: true }))
  return app
}

describe('requireCloudTasksAuth', () => {
  it('returns 503 when Cloud Tasks is not configured', async () => {
    delete process.env.CLOUD_TASKS_QUEUE
    const app = await makeApp()
    const res = await app.request('/process/job-1', { method: 'POST' })
    expect(res.status).toBe(503)
  })

  it('returns 401 when no Authorization header is present', async () => {
    const app = await makeApp()
    const res = await app.request('/process/job-1', { method: 'POST' })
    expect(res.status).toBe(401)
    expect(verifyIdToken).not.toHaveBeenCalled()
  })

  it('returns 401 when the token email does not match the configured service account', async () => {
    verifyIdToken.mockResolvedValue({
      getPayload: () => ({ email: 'someone-else@example.com' }),
    })
    const app = await makeApp()
    const res = await app.request('/process/job-1', {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-token' },
    })
    expect(res.status).toBe(401)
  })

  it('returns 401 when token verification throws', async () => {
    verifyIdToken.mockRejectedValue(new Error('invalid signature'))
    const app = await makeApp()
    const res = await app.request('/process/job-1', {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-token' },
    })
    expect(res.status).toBe(401)
  })

  it('calls next() when the token is valid and matches the service account', async () => {
    verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        email: 'tasks-invoker@fluency-checker-local.iam.gserviceaccount.com',
      }),
    })
    const app = await makeApp()
    const res = await app.request('/process/job-1', {
      method: 'POST',
      headers: { Authorization: 'Bearer fake-token' },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
