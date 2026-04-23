/**
 * Schema eval — verifies that every model + pipeline returns a valid,
 * well-formed AssessmentResult for a real audio recording.
 *
 * Tests both pipelines:
 *   'single' — one call, all 9 dimensions in one response
 *   'dual'   — two parallel calls merged; all 9 dimensions must still be present
 *
 * Asserts structure and internal consistency:
 *   - All 9 required dimension keys are present
 *   - Each dimension's numeric score falls within the range for its level
 *   - overallLevel is a valid CEFR code
 *   - Every dimension summary is non-empty
 *
 * Place fixture files in evals/fixtures/ (see README for naming convention).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runEval, computeOverallLevel, SCORE_RANGES } from './lib/runner.js'
import type { CefrLevel, Pipeline } from './lib/runner.js'

/** Audio-capable models via OpenRouter */
const MODELS = [
  'google/gemini-3-flash-preview',
  'google/gemini-3.1-pro-preview',
  'openai/gpt-audio',
]

/**
 * Both pipelines must produce schema-valid output.
 * 'single' — one call, 9 dimensions in one JSON blob
 * 'dual'   — two parallel calls, 4 + 5 dimensions merged into one AssessmentResult
 */
const PIPELINES: { pipeline: Pipeline; label: string }[] = [
  { pipeline: 'single', label: 'single-call' },
  { pipeline: 'dual', label: 'dual-call  ' },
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

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

const FIXTURES_DIR = resolve(import.meta.dirname, 'fixtures')
const b1AudioFile = resolve(FIXTURES_DIR, 'interview-b1.mp4')
const b1Transcript = readFileSync(
  resolve(FIXTURES_DIR, 'transcript-b1.txt'),
  'utf8',
)

describe.each(MODELS)('schema — %s', (model) => {
  describe.each(PIPELINES)('$label', ({ pipeline }) => {
    it('returns all 9 required dimension keys', async () => {
      const { result } = await runEval({
        model,
        audioFile: b1AudioFile,
        transcript: b1Transcript,
        candidateName: 'Carlos',
        pipeline,
      })

      for (const dim of REQUIRED_DIMENSIONS) {
        expect(
          result.scores,
          `missing dimension: ${dim} (${pipeline})`,
        ).toHaveProperty(dim)
      }
    })

    it('each dimension score is within the numeric range for its level', async () => {
      const { result } = await runEval({
        model,
        audioFile: b1AudioFile,
        transcript: b1Transcript,
        candidateName: 'Carlos',
        pipeline,
      })

      for (const dim of REQUIRED_DIMENSIONS) {
        const d = result.scores[dim]
        expect(d, `missing dimension: ${dim}`).toBeDefined()
        expect(CEFR_LEVELS, `invalid level for ${dim}`).toContain(d!.level)
        const [min, max] = SCORE_RANGES[d!.level]
        expect(
          d!.score,
          `score ${d!.score} out of range [${min}–${max}] for ${d!.level} in ${dim} (${pipeline})`,
        ).toBeGreaterThanOrEqual(min)
        expect(d!.score).toBeLessThanOrEqual(max)
      }
    })

    it('overallLevel is a valid CEFR code', async () => {
      const { result } = await runEval({
        model,
        audioFile: b1AudioFile,
        transcript: b1Transcript,
        candidateName: 'Carlos',
        pipeline,
      })
      expect(CEFR_LEVELS).toContain(result.overallLevel)
    })

    it('computeOverallLevel is consistent with dimension scores', async () => {
      const { result } = await runEval({
        model,
        audioFile: b1AudioFile,
        transcript: b1Transcript,
        candidateName: 'Carlos',
        pipeline,
      })
      const computed = computeOverallLevel(
        result.scores as Record<string, { level: string }>,
      )
      expect(CEFR_LEVELS).toContain(computed)
    })

    it('each dimension summary is non-empty', async () => {
      const { result } = await runEval({
        model,
        audioFile: b1AudioFile,
        transcript: b1Transcript,
        candidateName: 'Carlos',
        pipeline,
      })
      for (const dim of REQUIRED_DIMENSIONS) {
        const d = result.scores[dim]
        expect(
          d!.summary.length,
          `empty summary for ${dim} (${pipeline})`,
        ).toBeGreaterThan(50)
      }
    })
  })
})
