import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const createTask = vi.fn()
const queuePath = vi.fn(
  (project: string, location: string, queue: string) =>
    `projects/${project}/locations/${location}/queues/${queue}`,
)

vi.mock('@google-cloud/tasks', () => ({
  CloudTasksClient: vi.fn().mockImplementation(() => ({
    createTask,
    queuePath,
  })),
}))

vi.mock('./external-assessment', () => ({
  runExternalAssessment: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../db/external-repository', () => ({
  failExternalAssessment: vi.fn().mockResolvedValue(undefined),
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
  delete process.env.CLOUD_TASKS_QUEUE
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  vi.clearAllMocks()
  vi.resetModules()
})

const payload = {
  jobId: 'job-1',
  objectKey: 'recordings/external/job-1/recording.mp3',
  contentType: 'audio/mpeg',
  transcript: 'Hello, this is a test.',
  model: 'google/gemini-2.5-flash-lite',
  pipeline: 'single' as const,
}

describe('enqueueExternalProcessing', () => {
  it('direct mode (no CLOUD_TASKS_QUEUE): runs the job in-process', async () => {
    const { enqueueExternalProcessing } = await import('./external-queue')
    const { runExternalAssessment } = await import('./external-assessment')

    enqueueExternalProcessing(payload)
    await vi.waitFor(() => expect(runExternalAssessment).toHaveBeenCalled())

    expect(runExternalAssessment).toHaveBeenCalledWith(payload)
    expect(createTask).not.toHaveBeenCalled()
  })

  it('cloud-tasks mode (CLOUD_TASKS_QUEUE set): enqueues a task instead of running in-process', async () => {
    process.env.CLOUD_TASKS_QUEUE = 'external-assess'
    process.env.CLOUD_TASKS_PROJECT_ID = 'fluency-checker-local'
    process.env.CLOUD_TASKS_LOCATION = 'us-central1'
    process.env.CLOUD_TASKS_INTERNAL_BASE_URL =
      'https://fluency.example.run.app'
    process.env.CLOUD_TASKS_SERVICE_ACCOUNT_EMAIL =
      'tasks-invoker@fluency-checker-local.iam.gserviceaccount.com'
    createTask.mockResolvedValue([{ name: 'task-1' }])

    const { enqueueExternalProcessing } = await import('./external-queue')
    const { runExternalAssessment } = await import('./external-assessment')

    enqueueExternalProcessing(payload)
    await vi.waitFor(() => expect(createTask).toHaveBeenCalled())

    expect(runExternalAssessment).not.toHaveBeenCalled()
    const [[{ parent, task }]] = createTask.mock.calls
    expect(parent).toBe(
      'projects/fluency-checker-local/locations/us-central1/queues/external-assess',
    )
    expect(task.httpRequest.url).toBe(
      'https://fluency.example.run.app/internal/process/job-1',
    )
    expect(task.httpRequest.oidcToken.serviceAccountEmail).toBe(
      'tasks-invoker@fluency-checker-local.iam.gserviceaccount.com',
    )
    const decodedBody = Buffer.from(task.httpRequest.body, 'base64').toString(
      'utf8',
    )
    expect(JSON.parse(decodedBody)).toEqual(payload)
  })

  it('cloud-tasks mode: marks the job failed if enqueueing itself fails', async () => {
    process.env.CLOUD_TASKS_QUEUE = 'external-assess'
    process.env.CLOUD_TASKS_PROJECT_ID = 'fluency-checker-local'
    process.env.CLOUD_TASKS_LOCATION = 'us-central1'
    process.env.CLOUD_TASKS_INTERNAL_BASE_URL =
      'https://fluency.example.run.app'
    process.env.CLOUD_TASKS_SERVICE_ACCOUNT_EMAIL =
      'tasks-invoker@fluency-checker-local.iam.gserviceaccount.com'
    createTask.mockRejectedValue(new Error('permission denied'))

    const { enqueueExternalProcessing } = await import('./external-queue')
    const { failExternalAssessment } = await import('../db/external-repository')

    enqueueExternalProcessing(payload)
    await vi.waitFor(() => expect(failExternalAssessment).toHaveBeenCalled())

    expect(failExternalAssessment).toHaveBeenCalledWith(
      'job-1',
      expect.any(String),
    )
  })
})
