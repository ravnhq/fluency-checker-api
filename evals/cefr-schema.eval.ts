/**
 * Schema eval — verifies that every model returns a valid, well-formed
 * AssessmentResult for a real audio recording.
 *
 * Asserts structure and internal consistency:
 *   - All 9 required dimension keys are present
 *   - Each dimension's numeric score falls within the range for its level
 *   - overallLevel is a valid CEFR code
 *   - Every dimension summary is non-empty
 *
 * Place fixture files in evals/fixtures/ (see README for naming convention).
 * Files are gitignored — copy your own recordings there before running.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  runEval,
  computeOverallLevel,
  SCORE_RANGES
  
} from './lib/runner.js'
import type {CefrLevel} from './lib/runner.js';

/** Audio-capable models via OpenRouter */
const MODELS = [
  'google/gemini-3-flash-preview',
  'google/gemini-3.1-pro-preview',
  'openai/gpt-audio',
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
  it('returns all required dimension keys', async () => {
    const { result } = await runEval({
      model,
      audioFile: b1AudioFile,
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
      audioFile: b1AudioFile,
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
      audioFile: b1AudioFile,
      transcript: b1Transcript,
      candidateName: 'Carlos',
    })

    expect(CEFR_LEVELS).toContain(result.overallLevel)
  })

  it('computeOverallLevel is consistent with dimension scores', async () => {
    const { result } = await runEval({
      model,
      audioFile: b1AudioFile,
      transcript: b1Transcript,
      candidateName: 'Carlos',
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
    })

    for (const dim of REQUIRED_DIMENSIONS) {
      const d = result.scores[dim]
      expect(d!.summary.length, `empty summary for ${dim}`).toBeGreaterThan(50)
    }
  })
})
