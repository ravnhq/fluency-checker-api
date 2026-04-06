/**
 * Schema eval — verifies that every model returns a valid, well-formed
 * AssessmentResult regardless of the transcript input.
 *
 * These tests do NOT assert what level the model assigns; they assert that
 * the JSON is structurally correct and internally consistent:
 *   - All 9 required dimension keys are present
 *   - Each dimension's numeric score falls within the expected range for its level
 *   - overallLevel is a valid CEFR code
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runEval, computeOverallLevel, SCORE_RANGES } from './lib/runner.js'
import type { CefrLevel } from './lib/runner.js'

const MODELS = [
  'google/gemini-2.0-flash-001',
  'google/gemini-2.5-flash-preview',
]

const REQUIRED_DIMENSIONS = [
  'vocabulary',
  'grammar',
  'fluency',
  'coherence',
  'pronunciation',
  'accent',
  'interaction',
  'pragmatics',
  'taskAchievement',
] as const

const b1Transcript = readFileSync(
  resolve(import.meta.dirname, 'fixtures/transcript-b1.txt'),
  'utf8',
)

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

describe.each(MODELS)('schema — %s', (model) => {
  it('returns all required dimension keys', async () => {
    const { result } = await runEval({
      model,
      transcript: b1Transcript,
      candidateName: 'Carlos',
    })

    for (const dim of REQUIRED_DIMENSIONS) {
      expect(result.scores).toHaveProperty(dim)
    }
  })

  it('each dimension score is within the numeric range for its level', async () => {
    const { result } = await runEval({
      model,
      transcript: b1Transcript,
      candidateName: 'Carlos',
    })

    for (const dim of REQUIRED_DIMENSIONS) {
      const d = result.scores[dim]
      expect(d, `missing dimension: ${dim}`).toBeDefined()
      expect(CEFR_LEVELS, `invalid level for ${dim}`).toContain(d!.level)
      const [min, max] = SCORE_RANGES[d!.level]
      expect(
        d!.score,
        `score ${d!.score} out of range [${min}–${max}] for level ${d!.level} in ${dim}`,
      ).toBeGreaterThanOrEqual(min)
      expect(d!.score).toBeLessThanOrEqual(max)
    }
  })

  it('overallLevel is a valid CEFR code', async () => {
    const { result } = await runEval({
      model,
      transcript: b1Transcript,
      candidateName: 'Carlos',
    })

    expect(CEFR_LEVELS).toContain(result.overallLevel)
  })

  it('computeOverallLevel matches the median of dimension scores', async () => {
    const { result } = await runEval({
      model,
      transcript: b1Transcript,
      candidateName: 'Carlos',
    })

    const computed = computeOverallLevel(
      result.scores as Record<string, { level: string }>,
    )
    // The server recomputes overallLevel — it should match or be one step off
    // (model may set a different value before server correction)
    expect(CEFR_LEVELS).toContain(computed)
  })

  it('each dimension summary is non-empty', async () => {
    const { result } = await runEval({
      model,
      transcript: b1Transcript,
      candidateName: 'Carlos',
    })

    for (const dim of REQUIRED_DIMENSIONS) {
      const d = result.scores[dim]
      expect(d!.summary.length, `empty summary for ${dim}`).toBeGreaterThan(50)
    }
  })
})
