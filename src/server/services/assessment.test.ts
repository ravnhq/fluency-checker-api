import { describe, it, expect, vi } from 'vitest'
import { z } from 'zod'
import { generateText } from 'ai'
import type * as AiModule from 'ai'
import {
  computeOverallLevel,
  computeConfidence,
  computeNextLevelGuidance,
  toUserError,
  attemptWithRetry,
  generateAssessmentObject,
} from './assessment'
import {
  singleAssessmentSchema,
  deliverySchema,
  contentSchema,
} from './assessment-schema'

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof AiModule>()
  return { ...actual, generateText: vi.fn() }
})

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

  // Both real schemas (9-dim single-call, 4+7=11-dim merged dual) have an odd
  // dimension count today, which makes the even-count tie-break above
  // unreachable in practice. This is a deliberate regression guard: if a
  // future dimension is ever added/removed and the count becomes even, this
  // test fails loudly so someone makes a conscious call about that branch's
  // "take the lower value" behavior under the CURRENT threat model
  // (deflation) — instead of silently inheriting a default tuned for the
  // opposite (inflation) problem.
  it('the real schemas always have an odd dimension count (even-tie-break stays unreachable)', () => {
    expect(
      Object.keys(singleAssessmentSchema.shape.scores.shape).length % 2,
    ).toBe(1)
    const mergedDualCount =
      Object.keys(deliverySchema.shape.scores.shape).length +
      Object.keys(contentSchema.shape.scores.shape).length
    expect(mergedDualCount % 2).toBe(1)
  })

  // ── bounded mean/median blend (Stage 1 calibration fix) ──────────────────
  // Real-worked scenarios from the plan: a genuine top-band candidate whose
  // dimensions ordinally collapse into the wrong band because a bare
  // majority sits just inside it, even though their numeric scores tell a
  // different story.

  it('recovers one band via the mean when dimensions cluster at the top of the lower band', () => {
    // 11 dims (dual-pipeline shape): 6 at B1 scored near the top of that
    // band (58), 5 at C1 scored comfortably inside C1 (80). Median-of-labels
    // alone would report B1 (6/11 majority); the score-weighted mean pulls
    // it to B2 — a genuine one-band recovery, not just noise.
    const scores = {
      ...Object.fromEntries(
        ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [
          k,
          { level: 'B1', score: 58 },
        ]),
      ),
      ...Object.fromEntries(
        ['g', 'h', 'i', 'j', 'k'].map((k) => [k, { level: 'C1', score: 80 }]),
      ),
    }
    expect(computeOverallLevel(scores)).toBe('B2')
  })

  it('caps the mean-driven correction to one band above the median, never more', () => {
    // 6 dims at B1 scored at the very top of the band (59), 5 dims at C2
    // scored at the maximum (100). The raw score-weighted mean maps to C1 —
    // two bands above the B1 median — but the fix must cap the correction to
    // one band (B2), not follow the raw mean wherever it lands.
    const scores = {
      ...Object.fromEntries(
        ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [
          k,
          { level: 'B1', score: 59 },
        ]),
      ),
      ...Object.fromEntries(
        ['g', 'h', 'i', 'j', 'k'].map((k) => [k, { level: 'C2', score: 100 }]),
      ),
    }
    expect(computeOverallLevel(scores)).toBe('B2')
  })

  it('never moves below the median even when scores are lower than their own labels imply', () => {
    // Degenerate/defensive case: scores inconsistent with their own labels
    // (e.g. a C1 label with a low numeric score) must not drag the result
    // below what the label-only median already establishes.
    const scores = {
      a: { level: 'C1', score: 10 },
      b: { level: 'C1', score: 10 },
      c: { level: 'C1', score: 10 },
    }
    expect(computeOverallLevel(scores)).toBe('C1')
  })

  it('falls back to the pure median when no dimension carries a numeric score', () => {
    // Legacy-shaped input (level only, no score) — must behave exactly as
    // before this change, unconditionally.
    const scores = {
      a: { level: 'C1' },
      b: { level: 'C1' },
      c: { level: 'B1' },
    }
    expect(computeOverallLevel(scores)).toBe('C1')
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

// ── computeNextLevelGuidance ──────────────────────────────────────────────────

describe('computeNextLevelGuidance', () => {
  it('joins the 3 lowest-scoring dimensions by default', () => {
    const scores = {
      vocabulary: { score: 80, nextLevelGuidance: 'Use more idioms.' },
      grammar: { score: 40, nextLevelGuidance: 'Fix subject-verb agreement.' },
      fluency: { score: 90, nextLevelGuidance: 'Reduce filler words.' },
      coherence: { score: 55, nextLevelGuidance: 'Use more transitions.' },
      pronunciation: { score: 60, nextLevelGuidance: 'Work on word stress.' },
    }
    expect(computeNextLevelGuidance(scores)).toBe(
      'Fix subject-verb agreement. Use more transitions. Work on word stress.',
    )
  })

  it('respects a custom count', () => {
    const scores = {
      a: { score: 30, nextLevelGuidance: 'A guidance.' },
      b: { score: 20, nextLevelGuidance: 'B guidance.' },
      c: { score: 10, nextLevelGuidance: 'C guidance.' },
    }
    expect(computeNextLevelGuidance(scores, 1)).toBe('C guidance.')
    expect(computeNextLevelGuidance(scores, 2)).toBe('C guidance. B guidance.')
  })

  it('breaks ties by original (insertion) order, stably', () => {
    const scores = {
      a: { score: 50, nextLevelGuidance: 'A guidance.' },
      b: { score: 50, nextLevelGuidance: 'B guidance.' },
      c: { score: 50, nextLevelGuidance: 'C guidance.' },
    }
    expect(computeNextLevelGuidance(scores, 2)).toBe('A guidance. B guidance.')
  })

  it('skips dimensions with no nextLevelGuidance (e.g. the legacy single-call pipeline)', () => {
    const scores = {
      vocabulary: { score: 40, nextLevelGuidance: undefined },
      grammar: { score: 50, nextLevelGuidance: 'Fix tenses.' },
    }
    expect(computeNextLevelGuidance(scores)).toBe('Fix tenses.')
  })

  it('skips undefined dimension entries', () => {
    const scores = {
      a: { score: 40, nextLevelGuidance: 'A guidance.' },
      b: undefined,
    }
    expect(computeNextLevelGuidance(scores)).toBe('A guidance.')
  })

  it('returns undefined when no dimension has nextLevelGuidance', () => {
    const scores = {
      vocabulary: { score: 40 },
      grammar: { score: 50 },
    }
    expect(computeNextLevelGuidance(scores)).toBeUndefined()
  })

  it('returns undefined for empty scores', () => {
    expect(computeNextLevelGuidance({})).toBeUndefined()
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

  it('defaults a mistake with an invalid type to "Word choice" rather than rejecting the whole assessment', () => {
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
          type: 'Spelling',
          said: 'x',
          fix: 'y',
          tip: 'z',
          timeSec: 1,
          severity: 'minor',
        },
      ],
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.mistakes[0].type).toBe('Word choice')
    }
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
        professionalCommunication: validDim,
        discourseManagement: validDim,
      },
      contentSummary:
        'Good range of vocabulary with occasional grammar errors.',
      mistakes: [],
    })
    expect(result.success).toBe(true)
  })

  it('accepts a dimension with nextLevelGuidance populated', () => {
    const result = contentSchema.safeParse({
      scores: {
        vocabulary: { ...validDim, nextLevelGuidance: 'Use more idioms.' },
        grammar: validDim,
        coherence: validDim,
        pragmatics: validDim,
        taskAchievement: validDim,
        professionalCommunication: validDim,
        discourseManagement: validDim,
      },
      contentSummary:
        'Good range of vocabulary with occasional grammar errors.',
      mistakes: [],
    })
    expect(result.success).toBe(true)
  })

  it('rejects if a new dimension (professionalCommunication/discourseManagement) is missing', () => {
    const result = contentSchema.safeParse({
      scores: {
        vocabulary: validDim,
        grammar: validDim,
        coherence: validDim,
        pragmatics: validDim,
        taskAchievement: validDim,
        // professionalCommunication and discourseManagement omitted
      },
      contentSummary: 'x'.repeat(10),
      mistakes: [],
    })
    expect(result.success).toBe(false)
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

// ── generateAssessmentObject — JSON repair fallback ──────────────────────────
// Covers the manual-parse path used for models without structured-output
// support (see supportsStructuredOutput/NO_STRUCTURED_OUTPUT_MODELS above).
// Both malformed shapes below are taken directly from real openai/gpt-audio
// failures observed against production during the 2026-08-05 eval run.

describe('generateAssessmentObject — JSON repair fallback', () => {
  const testSchema = z.object({ overallLevel: z.string(), summary: z.string() })
  const baseOpts = {
    model: 'openai/gpt-audio',
    llmModel: {} as never,
    schema: testSchema,
    messages: [],
  }

  function mockGenerateTextOnce(text: string) {
    vi.mocked(generateText).mockResolvedValueOnce({
      text,
      usage: {},
    } as Awaited<ReturnType<typeof generateText>>)
  }

  it('repairs an invalid escape sequence before validating', async () => {
    // `\'` is not a valid JSON escape — this exact shape produced
    // "Bad escaped character in JSON" against openai/gpt-audio in production.
    mockGenerateTextOnce(
      `{"overallLevel": "B1", "summary": "Uses \\'basic\\' vocabulary throughout."}`,
    )

    const { object } = await generateAssessmentObject(baseOpts)

    expect(object).toEqual({
      overallLevel: 'B1',
      summary: "Uses 'basic' vocabulary throughout.",
    })
  })

  it('repairs an unescaped quote inside a string value', async () => {
    // Mirrors the "Expected ',' or '}' after property value" failure mode
    // observed in production — a literal, unescaped " inside a string.
    mockGenerateTextOnce(
      `{"overallLevel": "C1", "summary": "He said "hello" fluently."}`,
    )

    const { object } = await generateAssessmentObject(baseOpts)

    expect(object.overallLevel).toBe('C1')
  })

  it('still throws a descriptive error when the text cannot be repaired into valid JSON', async () => {
    mockGenerateTextOnce('')

    await expect(generateAssessmentObject(baseOpts)).rejects.toThrow(
      /Model response was not valid JSON \(openai\/gpt-audio\)/,
    )
  })

  it('parses cleanly-formed JSON without needing repair', async () => {
    mockGenerateTextOnce(
      `{"overallLevel": "B2", "summary": "Solid, consistent performance."}`,
    )

    const { object } = await generateAssessmentObject(baseOpts)

    expect(object).toEqual({
      overallLevel: 'B2',
      summary: 'Solid, consistent performance.',
    })
  })
})
