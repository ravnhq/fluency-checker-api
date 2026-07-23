import { describe, it, expect, vi } from 'vitest'
import {
  computeOverallLevel,
  computeConfidence,
  toUserError,
  attemptWithRetry,
} from './assessment'
import {
  singleAssessmentSchema,
  deliverySchema,
  contentSchema,
} from './assessment-schema'

// ── computeOverallLevel ───────────────────────────────────────────────────────

describe('computeOverallLevel', () => {
  it('returns the median for an odd number of dimensions', () => {
    // sorted: A2 B1 B1 B2 C1 — median is B1
    const scores = {
      a: { level: 'B2' },
      b: { level: 'B1' },
      c: { level: 'A2' },
      d: { level: 'C1' },
      e: { level: 'B1' },
    }
    expect(computeOverallLevel(scores)).toBe('B1')
  })

  it('takes the lower middle value for an even number of dimensions (conservative)', () => {
    // sorted: B1 B1 B2 B2 — median is lower of [B1,B2] = B1
    const scores = {
      a: { level: 'B2' },
      b: { level: 'B1' },
      c: { level: 'B2' },
      d: { level: 'B1' },
    }
    expect(computeOverallLevel(scores)).toBe('B1')
  })

  it('falls back to B1 when scores is empty', () => {
    expect(computeOverallLevel({})).toBe('B1')
  })

  it('skips undefined entries', () => {
    const scores = {
      a: { level: 'C1' },
      b: undefined,
      c: { level: 'C1' },
    }
    expect(computeOverallLevel(scores)).toBe('C1')
  })

  it('handles all 9 standard dimensions', () => {
    const allB2 = Object.fromEntries(
      [
        'vocabulary',
        'grammar',
        'fluency',
        'coherence',
        'pronunciation',
        'accent',
        'interaction',
        'pragmatics',
        'taskAchievement',
      ].map((k) => [k, { level: 'B2' }]),
    )
    expect(computeOverallLevel(allB2)).toBe('B2')
  })
})

// ── computeConfidence ─────────────────────────────────────────────────────────

describe('computeConfidence', () => {
  it('returns high when all dimensions are within 1 level', () => {
    const scores = {
      a: { level: 'B1' },
      b: { level: 'B2' },
      c: { level: 'B1' },
    }
    expect(computeConfidence(scores, 'C1')).toBe('high')
  })

  it('returns medium when spread is exactly 2 levels', () => {
    const scores = {
      a: { level: 'A2' },
      b: { level: 'B1' },
      c: { level: 'B2' },
    }
    expect(computeConfidence(scores, 'C1')).toBe('medium')
  })

  it('returns low when spread is 3+ levels', () => {
    const scores = {
      a: { level: 'A1' },
      b: { level: 'B2' },
      c: { level: 'C1' },
    }
    expect(computeConfidence(scores, 'C1')).toBe('low')
  })

  it('always returns low for B1 overall level regardless of spread', () => {
    const tightScores = { a: { level: 'B1' }, b: { level: 'B1' } }
    expect(computeConfidence(tightScores, 'B1')).toBe('low')
  })

  it('always returns low for B2 overall level regardless of spread', () => {
    const tightScores = { a: { level: 'B2' }, b: { level: 'B2' } }
    expect(computeConfidence(tightScores, 'B2')).toBe('low')
  })

  it('returns low for empty scores', () => {
    expect(computeConfidence({}, 'C1')).toBe('low')
  })
})

// ── toUserError ───────────────────────────────────────────────────────────────

describe('toUserError', () => {
  it('maps AWS signature errors to a storage credentials message', () => {
    const err = new Error(
      'The request signature we calculated does not match the signature you provided. Check your secret access key and signing method.',
    )
    expect(toUserError(err)).toMatch(/storage credentials/i)
  })

  it('maps Access Denied to a storage access message', () => {
    expect(toUserError(new Error('Access Denied'))).toMatch(
      /storage access denied/i,
    )
  })

  it('maps NoSuchKey to a file-not-found message', () => {
    expect(toUserError(new Error('NoSuchKey'))).toMatch(/not found in storage/i)
  })

  it('maps OpenRouter user-not-found to a credentials message', () => {
    expect(toUserError(new Error('User not found.'))).toMatch(
      /AI provider credentials/i,
    )
  })

  it('maps rate limit errors', () => {
    expect(toUserError(new Error('Rate limit exceeded'))).toMatch(/rate limit/i)
  })

  it('maps Grain download failures', () => {
    expect(
      toUserError(new Error('Failed to download Grain recording: 403')),
    ).toMatch(/grain/i)
  })

  it('maps ffmpeg errors', () => {
    expect(toUserError(new Error('ffmpeg exited with code 1'))).toMatch(
      /audio extraction/i,
    )
  })

  it('returns a generic safe fallback for unknown errors', () => {
    const result = toUserError(new Error('some completely internal thing'))
    expect(result).toMatch(/please try again/i)
    expect(result).not.toMatch(/internal/i)
  })

  it('handles non-Error values', () => {
    expect(() => toUserError('raw string error')).not.toThrow()
  })
})

// ── Zod schemas ───────────────────────────────────────────────────────────────

describe('singleAssessmentSchema', () => {
  const validDim = {
    level: 'B1',
    score: 50,
    summary: 'Adequate performance on this dimension.',
  }

  it('accepts a valid 9-dimension result', () => {
    const result = singleAssessmentSchema.safeParse({
      overallLevel: 'B1',
      scores: {
        vocabulary: validDim,
        grammar: validDim,
        fluency: validDim,
        coherence: validDim,
        pronunciation: validDim,
        accent: validDim,
        interaction: validDim,
        pragmatics: validDim,
        taskAchievement: validDim,
      },
      summary: 'Overall the candidate demonstrated B1 proficiency.',
      mistakes: [],
    })
    expect(result.success).toBe(true)
  })

  it('rejects an invalid CEFR level', () => {
    const result = singleAssessmentSchema.safeParse({
      overallLevel: 'X9',
      scores: {},
      summary: 'test',
    })
    expect(result.success).toBe(false)
  })

  it('rejects a score outside 0-100', () => {
    const result = singleAssessmentSchema.safeParse({
      overallLevel: 'B1',
      scores: {
        vocabulary: { level: 'B1', score: 150, summary: 'x'.repeat(10) },
      },
      summary: 'x'.repeat(10),
    })
    expect(result.success).toBe(false)
  })

  it('rejects when mistakes is missing', () => {
    const result = singleAssessmentSchema.safeParse({
      overallLevel: 'B1',
      scores: {
        vocabulary: validDim,
        grammar: validDim,
        fluency: validDim,
        coherence: validDim,
        pronunciation: validDim,
        accent: validDim,
        interaction: validDim,
        pragmatics: validDim,
        taskAchievement: validDim,
      },
      summary: 'Overall the candidate demonstrated B1 proficiency.',
    })
    expect(result.success).toBe(false)
  })

  it('accepts a populated mistakes array with all fields', () => {
    const result = singleAssessmentSchema.safeParse({
      overallLevel: 'B1',
      scores: {
        vocabulary: validDim,
        grammar: validDim,
        fluency: validDim,
        coherence: validDim,
        pronunciation: validDim,
        accent: validDim,
        interaction: validDim,
        pragmatics: validDim,
        taskAchievement: validDim,
      },
      summary: 'Overall the candidate demonstrated B1 proficiency.',
      mistakes: [
        {
          type: 'Verb tense',
          said: 'I have went there',
          fix: 'I went there',
          tip: 'Use simple past for completed actions with a specific time.',
          timeSec: 42.5,
          severity: 'moderate',
        },
      ],
    })
    expect(result.success).toBe(true)
  })

  it('rejects a mistake with an invalid type', () => {
    const result = singleAssessmentSchema.safeParse({
      overallLevel: 'B1',
      scores: {},
      summary: 'x'.repeat(10),
      mistakes: [
        {
          type: 'Spelling',
          said: 'x',
          fix: 'y',
          tip: 'z',
          timeSec: 1,
          severity: 'minor',
        },
      ],
    })
    expect(result.success).toBe(false)
  })

  it('rejects a mistake with a negative timeSec', () => {
    const result = singleAssessmentSchema.safeParse({
      overallLevel: 'B1',
      scores: {},
      summary: 'x'.repeat(10),
      mistakes: [
        {
          type: 'Filler',
          said: 'um',
          fix: '(remove filler)',
          tip: 'z',
          timeSec: -1,
          severity: 'minor',
        },
      ],
    })
    expect(result.success).toBe(false)
  })
})

describe('deliverySchema', () => {
  const validDim = {
    level: 'B2',
    score: 65,
    summary: 'Good delivery on this dimension.',
  }

  it('accepts valid delivery dimensions', () => {
    const result = deliverySchema.safeParse({
      scores: {
        pronunciation: validDim,
        fluency: validDim,
        accent: validDim,
        interaction: validDim,
      },
      deliverySummary: 'Clear pronunciation with minimal accent interference.',
      mistakes: [],
    })
    expect(result.success).toBe(true)
  })

  it('rejects if a delivery dimension is missing', () => {
    const result = deliverySchema.safeParse({
      scores: { pronunciation: validDim, fluency: validDim },
      deliverySummary: 'x'.repeat(10),
    })
    expect(result.success).toBe(false)
  })
})

describe('contentSchema', () => {
  const validDim = {
    level: 'B2',
    score: 65,
    summary: 'Good content on this dimension.',
  }

  it('accepts valid content dimensions', () => {
    const result = contentSchema.safeParse({
      scores: {
        vocabulary: validDim,
        grammar: validDim,
        coherence: validDim,
        pragmatics: validDim,
        taskAchievement: validDim,
      },
      contentSummary:
        'Good range of vocabulary with occasional grammar errors.',
      mistakes: [],
    })
    expect(result.success).toBe(true)
  })

  it('rejects if a content dimension is missing', () => {
    const result = contentSchema.safeParse({
      scores: { vocabulary: validDim },
      contentSummary: 'x'.repeat(10),
    })
    expect(result.success).toBe(false)
  })
})

// ── attemptWithRetry ──────────────────────────────────────────────────────────

describe('attemptWithRetry', () => {
  it('returns the result on the first success, without retrying', async () => {
    const factory = vi.fn().mockResolvedValue('ok')
    const log = vi.fn().mockResolvedValue(undefined)

    const result = await attemptWithRetry('delivery', factory, log)

    expect(result).toBe('ok')
    expect(factory).toHaveBeenCalledTimes(1)
    expect(log).not.toHaveBeenCalled()
  })

  it('retries once after a failure and succeeds on the second attempt', async () => {
    const factory = vi
      .fn()
      .mockRejectedValueOnce(new Error('no object generated'))
      .mockResolvedValueOnce('ok on retry')
    const log = vi.fn().mockResolvedValue(undefined)

    const result = await attemptWithRetry('delivery', factory, log)

    expect(result).toBe('ok on retry')
    expect(factory).toHaveBeenCalledTimes(2)
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('attempt 1 failed — retrying'),
    )
  })

  it('succeeds on the third attempt (2 retries)', async () => {
    const factory = vi
      .fn()
      .mockRejectedValueOnce(new Error('no object generated'))
      .mockRejectedValueOnce(new Error('no object generated again'))
      .mockResolvedValueOnce('ok on third try')
    const log = vi.fn().mockResolvedValue(undefined)

    const result = await attemptWithRetry('delivery', factory, log)

    expect(result).toBe('ok on third try')
    expect(factory).toHaveBeenCalledTimes(3)
    expect(log).toHaveBeenCalledTimes(2)
  })

  it('throws the last error once all attempts are exhausted, logging a retry announcement after each non-final failure', async () => {
    const err = new Error('still no object generated')
    const factory = vi.fn().mockRejectedValue(err)
    const log = vi.fn().mockResolvedValue(undefined)

    await expect(attemptWithRetry('content', factory, log)).rejects.toBe(err)
    expect(factory).toHaveBeenCalledTimes(3)
    // Retry announcements after attempts 1 and 2 — none after the final,
    // non-retried failure on attempt 3.
    expect(log).toHaveBeenCalledTimes(2)
  })
})
