import { describe, it, expect, beforeEach } from 'vitest'
import { cleanDb, seedUser } from '../test/helpers'
import {
  insertAssessment,
  getAssessment,
  listAssessments,
  completeAssessment,
  failAssessment,
  deleteAssessment,
  getSetting,
  createUploadIntent,
  consumeUploadIntent,
  setSetting,
  getSettings,
} from './repository'

beforeEach(async () => {
  await cleanDb()
  await seedUser()
})

const BASE_ASSESSMENT = {
  id: 'assess-1',
  userId: 'test-user-1',
  candidateName: 'Alice',
  provider: 'openrouter',
  model: 'google/gemini-2.0-flash',
  recordingFileName: 'interview.mp4',
  hasTranscript: true,
}

describe('insertAssessment / getAssessment', () => {
  it('inserts and retrieves an assessment by id', async () => {
    await insertAssessment(BASE_ASSESSMENT)
    const result = await getAssessment('assess-1', 'test-user-1')
    expect(result).not.toBeNull()
    expect(result?.candidateName).toBe('Alice')
    expect(result?.status).toBe('processing')
  })

  it('returns null when userId does not match (user isolation)', async () => {
    await insertAssessment(BASE_ASSESSMENT)
    const result = await getAssessment('assess-1', 'other-user')
    expect(result).toBeNull()
  })
})

describe('listAssessments', () => {
  beforeEach(async () => {
    await insertAssessment({
      ...BASE_ASSESSMENT,
      id: 'assess-1',
      candidateName: 'Alice',
    })
    await insertAssessment({
      ...BASE_ASSESSMENT,
      id: 'assess-2',
      candidateName: 'Bob',
    })
    await insertAssessment({
      ...BASE_ASSESSMENT,
      id: 'assess-3',
      candidateName: 'Carol',
    })
    // Complete one of them
    await completeAssessment('assess-2', JSON.stringify({ overallLevel: 'B2' }))
  })

  it('returns all assessments for user', async () => {
    const { data, total } = await listAssessments({}, 'test-user-1')
    expect(data).toHaveLength(3)
    expect(total).toBe(3)
  })

  it('filters by status', async () => {
    const { data, total } = await listAssessments(
      { status: 'completed' },
      'test-user-1',
    )
    expect(data).toHaveLength(1)
    expect(total).toBe(1)
    expect(data[0].candidateName).toBe('Bob')
  })

  it('filters by candidateName (partial match)', async () => {
    const { data, total } = await listAssessments(
      { candidateName: 'Ali' },
      'test-user-1',
    )
    expect(data).toHaveLength(1)
    expect(total).toBe(1)
    expect(data[0].candidateName).toBe('Alice')
  })

  it('respects limit and offset', async () => {
    const { data } = await listAssessments(
      { limit: 2, offset: 0 },
      'test-user-1',
    )
    expect(data).toHaveLength(2)
    const { data: page2 } = await listAssessments(
      { limit: 2, offset: 2 },
      'test-user-1',
    )
    expect(page2).toHaveLength(1)
  })

  it('returns empty for a different user', async () => {
    const { data, total } = await listAssessments({}, 'other-user')
    expect(data).toHaveLength(0)
    expect(total).toBe(0)
  })
})

describe('completeAssessment / failAssessment', () => {
  beforeEach(async () => {
    await insertAssessment(BASE_ASSESSMENT)
  })

  it('sets status to completed and stores resultJson', async () => {
    await completeAssessment('assess-1', '{"overallLevel":"C1"}')
    const result = await getAssessment('assess-1', 'test-user-1')
    expect(result?.status).toBe('completed')
    expect(result?.result).toEqual({ overallLevel: 'C1' })
  })

  it('sets status to failed and stores error', async () => {
    await failAssessment('assess-1', 'Something went wrong')
    const result = await getAssessment('assess-1', 'test-user-1')
    expect(result?.status).toBe('failed')
    expect(result?.error).toBe('Something went wrong')
  })
})

describe('deleteAssessment', () => {
  it('returns true and removes the assessment', async () => {
    await insertAssessment(BASE_ASSESSMENT)
    const deleted = await deleteAssessment('assess-1', 'test-user-1')
    expect(deleted).toBe(true)
    const result = await getAssessment('assess-1', 'test-user-1')
    expect(result).toBeNull()
  })

  it('returns false for non-existent id', async () => {
    const deleted = await deleteAssessment('does-not-exist', 'test-user-1')
    expect(deleted).toBe(false)
  })
})

describe('getSetting / setSetting / getSettings', () => {
  it('upserts and reads a setting', async () => {
    await setSetting('theme', 'dark', 'test-user-1')
    const value = await getSetting('theme', 'test-user-1')
    expect(value).toBe('dark')
  })

  it('overwrites an existing setting', async () => {
    await setSetting('theme', 'dark', 'test-user-1')
    await setSetting('theme', 'light', 'test-user-1')
    const value = await getSetting('theme', 'test-user-1')
    expect(value).toBe('light')
  })

  it('returns null for unknown key', async () => {
    const value = await getSetting('does_not_exist', 'test-user-1')
    expect(value).toBeNull()
  })

  it('returns null for different userId (isolation)', async () => {
    await setSetting('theme', 'dark', 'test-user-1')
    const value = await getSetting('theme', 'other-user')
    expect(value).toBeNull()
  })

  it('getSettings returns a map of keys', async () => {
    await setSetting('theme', 'dark', 'test-user-1')
    await setSetting('lang', 'en', 'test-user-1')
    const map = await getSettings(['theme', 'lang', 'missing'], 'test-user-1')
    expect(map).toEqual({ theme: 'dark', lang: 'en', missing: null })
  })
})

describe('createUploadIntent / consumeUploadIntent', () => {
  const FUTURE = new Date(Date.now() + 900_000).toISOString()
  const PAST = new Date(Date.now() - 1000).toISOString()

  const BASE_INTENT = {
    id: 'intent-1',
    userId: 'test-user-1',
    objectKey: 'recordings/test-user-1/uuid/file.mp4',
    contentType: 'video/mp4',
    fileSize: 1024,
    expiresAt: FUTURE,
  }

  it('consume returns stored metadata and marks as used', async () => {
    await createUploadIntent(BASE_INTENT)
    const result = await consumeUploadIntent(
      BASE_INTENT.objectKey,
      'test-user-1',
    )
    expect(result).toEqual({ contentType: 'video/mp4', fileSize: 1024 })
  })

  it('returns null when objectKey not found', async () => {
    const result = await consumeUploadIntent(
      'recordings/missing/key.mp4',
      'test-user-1',
    )
    expect(result).toBeNull()
  })

  it('returns null when userId does not match (isolation)', async () => {
    await createUploadIntent(BASE_INTENT)
    const result = await consumeUploadIntent(
      BASE_INTENT.objectKey,
      'other-user',
    )
    expect(result).toBeNull()
  })

  it('returns null when intent has expired', async () => {
    await createUploadIntent({ ...BASE_INTENT, expiresAt: PAST })
    const result = await consumeUploadIntent(
      BASE_INTENT.objectKey,
      'test-user-1',
    )
    expect(result).toBeNull()
  })

  it('returns null when already consumed (idempotency)', async () => {
    await createUploadIntent(BASE_INTENT)
    await consumeUploadIntent(BASE_INTENT.objectKey, 'test-user-1') // first call succeeds
    const second = await consumeUploadIntent(
      BASE_INTENT.objectKey,
      'test-user-1',
    )
    expect(second).toBeNull()
  })
})
