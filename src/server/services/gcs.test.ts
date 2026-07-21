import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const getSignedUrl = vi.fn()

vi.mock('@google-cloud/storage', () => ({
  Storage: vi.fn().mockImplementation(() => ({
    bucket: () => ({
      file: () => ({ getSignedUrl }),
    }),
  })),
}))

const saved: Record<string, string | undefined> = {}
const ENV_KEYS = [
  'GCS_BUCKET',
  'GCS_PROJECT_ID',
  'GCS_EMULATOR_HOST',
  'GCS_CLIENT_EMAIL',
  'GCS_PRIVATE_KEY',
]

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key]
  process.env.GCS_BUCKET = 'fluency-dev-gcs'
  process.env.GCS_PROJECT_ID = 'fluency-checker-local'
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  vi.clearAllMocks()
  vi.resetModules()
})

describe('createUploadUrl', () => {
  it('returns the real GCS signed URL unchanged when no emulator is configured', async () => {
    delete process.env.GCS_EMULATOR_HOST
    getSignedUrl.mockResolvedValue([
      'https://storage.googleapis.com/fluency-dev-gcs/recordings/foo.mp3?X-Goog-Signature=abc',
    ])

    const { createUploadUrl } = await import('./gcs')
    const url = await createUploadUrl('recordings/foo.mp3', 'audio/mpeg')

    expect(url).toBe(
      'https://storage.googleapis.com/fluency-dev-gcs/recordings/foo.mp3?X-Goog-Signature=abc',
    )
  })

  it('rewrites the URL to the media-upload endpoint when pointed at the emulator', async () => {
    process.env.GCS_EMULATOR_HOST = 'http://fake-gcs:4443'
    getSignedUrl.mockResolvedValue([
      'http://fake-gcs:4443/fluency-dev-gcs/recordings/external/abc/foo.mp3?X-Goog-Signature=xyz',
    ])

    const { createUploadUrl } = await import('./gcs')
    const url = await createUploadUrl(
      'recordings/external/abc/foo.mp3',
      'audio/mpeg',
    )
    const parsed = new URL(url)

    expect(parsed.pathname).toBe('/upload/storage/v1/b/fluency-dev-gcs/o')
    expect(parsed.searchParams.get('uploadType')).toBe('media')
    expect(parsed.searchParams.get('name')).toBe(
      'recordings/external/abc/foo.mp3',
    )
    expect(parsed.searchParams.get('X-Goog-Signature')).toBe('xyz')
  })
})
