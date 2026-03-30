import { describe, it, expect } from 'vitest'
import { HTTPException } from 'hono/http-exception'
import {
  validateAssessR2Form,
  validateGrainAssess,
  validateAssessForm,
} from './validation'

describe('validateAssessR2Form', () => {
  const valid = {
    objectKey: 'recordings/abc/file.mp4',
    originalFileName: 'interview.mp4',
    contentType: 'video/mp4',
    transcript: 'Alice: Hello.',
    model: 'google/gemini-2.0-flash',
    candidateName: 'Alice',
  }

  it('returns typed data for valid body', () => {
    const result = validateAssessR2Form(valid)
    expect(result.objectKey).toBe(valid.objectKey)
    expect(result.model).toBe(valid.model)
    expect(result.debug).toBe(false)
  })

  it('throws 400 when objectKey is missing', () => {
    const body = { ...valid, objectKey: '' }
    expect(() => validateAssessR2Form(body)).toThrow(HTTPException)
    try {
      validateAssessR2Form(body)
    } catch (e) {
      expect((e as HTTPException).status).toBe(400)
    }
  })

  it('throws 400 for invalid contentType', () => {
    const body = { ...valid, contentType: 'text/plain' }
    expect(() => validateAssessR2Form(body)).toThrow(HTTPException)
  })

  it('throws 400 for empty transcript', () => {
    const body = { ...valid, transcript: '   ' }
    expect(() => validateAssessR2Form(body)).toThrow(HTTPException)
  })
})

describe('validateGrainAssess', () => {
  const valid = {
    sourceType: 'grain' as const,
    grainRecordingId: 'grain-abc-123',
    model: 'google/gemini-2.0-flash',
    candidateName: 'Bob',
  }

  it('returns typed data for valid body', () => {
    const result = validateGrainAssess(valid)
    expect(result.grainRecordingId).toBe(valid.grainRecordingId)
    expect(result.debug).toBe(false)
  })

  it('throws 400 when grainRecordingId is missing', () => {
    const body = { ...valid, grainRecordingId: '' }
    expect(() => validateGrainAssess(body)).toThrow(HTTPException)
  })

  it('throws 400 for wrong sourceType', () => {
    const body = { ...valid, sourceType: 'upload' }
    expect(() => validateGrainAssess(body)).toThrow(HTTPException)
  })
})

describe('validateAssessForm', () => {
  function makeFormData(overrides: Record<string, string | File> = {}): FormData {
    const fd = new FormData()
    const defaults: Record<string, string | File> = {
      file: new File(['audio data'], 'test.mp3', { type: 'audio/mpeg' }),
      transcript: 'Alice: Hello.',
      model: 'google/gemini-2.0-flash',
      candidateName: 'Alice',
    }
    const merged = { ...defaults, ...overrides }
    for (const [k, v] of Object.entries(merged)) fd.append(k, v as string | Blob)
    return fd
  }

  it('returns typed data for valid FormData', () => {
    const result = validateAssessForm(makeFormData())
    expect(result.model).toBe('google/gemini-2.0-flash')
    expect(result.file.name).toBe('test.mp3')
    expect(result.debug).toBe(false)
  })

  it('throws 400 for wrong MIME type', () => {
    const fd = makeFormData({
      file: new File(['data'], 'doc.pdf', { type: 'application/pdf' }),
    })
    expect(() => validateAssessForm(fd)).toThrow(HTTPException)
  })

  it('throws 400 for oversized file (>200 MB)', () => {
    const MAX = 200 * 1024 * 1024
    const bigFile = new File([new Uint8Array(MAX + 1)], 'big.mp4', {
      type: 'video/mp4',
    })
    const fd = makeFormData({ file: bigFile })
    expect(() => validateAssessForm(fd)).toThrow(HTTPException)
  })
})
