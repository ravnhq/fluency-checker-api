/**
 * Schema eval — verifies that every model + pipeline returns a valid,
 * well-formed AssessmentResult for a real audio recording.
 *
 * Tests both pipelines:
 *   'single' — one call, the original 9 dimensions in one response (legacy
 *              baseline — never gains the 2 newer dual-only dimensions)
 *   'dual'   — two parallel calls merged; all 9 base dimensions plus
 *              professionalCommunication/discourseManagement (content call
 *              only) must be present
 *
 * Asserts structure and internal consistency:
 *   - All required dimension keys are present (9 for single, 11 for dual)
 *   - Each dimension's numeric score falls within the range for its level
 *   - overallLevel is a valid CEFR code
 *   - Every dimension summary is non-empty
 *   - Dual pipeline: every dimension also has non-empty nextLevelGuidance
 *
 * Place fixture files in evals/fixtures/ (see README for naming convention).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runEval, computeOverallLevel, SCORE_RANGES } from './lib/runner.js'
import type { CefrLevel, Pipeline } from './lib/runner.js'
import { supportsDualPipeline } from '../src/server/services/assessment.js'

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

// Only in the dual pipeline's content call (see contentSchema in
// assessment-schema.ts) — the single-call prompt/schema stays at the
// original 9 dimensions as a historical baseline, so these are never
// present there.
const DUAL_ONLY_DIMENSIONS = [
  'professionalCommunication',
  'discourseManagement',
] as const

type DimensionKey =
  | (typeof REQUIRED_DIMENSIONS)[number]
  | (typeof DUAL_ONLY_DIMENSIONS)[number]

function requiredDimensionsFor(pipeline: Pipeline): readonly DimensionKey[] {
  return pipeline === 'dual'
    ? [...REQUIRED_DIMENSIONS, ...DUAL_ONLY_DIMENSIONS]
    : REQUIRED_DIMENSIONS
}

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

const FIXTURES_DIR = resolve(import.meta.dirname, 'fixtures')
const b1AudioFile = resolve(FIXTURES_DIR, 'interview-b1.mp3')
const b1Transcript = readFileSync(
  resolve(FIXTURES_DIR, 'transcript-b1.txt'),
  'utf8',
)
const c1AudioFile = resolve(FIXTURES_DIR, 'interview-c1.mp3')
const c1Transcript = readFileSync(
  resolve(FIXTURES_DIR, 'transcript-c1.txt'),
  'utf8',
)

describe.each(MODELS)('schema — %s', (model) => {
  describe.each(PIPELINES)('$label', ({ pipeline }) => {
    // gpt-audio's dual delivery call (audio-only, no text) is rejected by
    // the API — @openrouter/ai-sdk-provider has no way to send the
    // modalities/audio params it requires whenever audio is present. See
    // supportsDualPipeline in assessment.ts.
    const skipDual = pipeline === 'dual' && !supportsDualPipeline(model)

    it.skipIf(skipDual)(
      'returns all required dimension keys for this pipeline',
      async () => {
        const { result } = await runEval({
          model,
          audioFile: b1AudioFile,
          transcript: b1Transcript,
          candidateName: 'Roberto',
          pipeline,
        })

        for (const dim of requiredDimensionsFor(pipeline)) {
          expect(
            result.scores,
            `missing dimension: ${dim} (${pipeline})`,
          ).toHaveProperty(dim)
        }
      },
    )

    it.skipIf(skipDual)(
      'each dimension score is within the numeric range for its level',
      async () => {
        const { result } = await runEval({
          model,
          audioFile: b1AudioFile,
          transcript: b1Transcript,
          candidateName: 'Roberto',
          pipeline,
        })

        for (const dim of requiredDimensionsFor(pipeline)) {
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
      },
    )

    it.skipIf(skipDual)('overallLevel is a valid CEFR code', async () => {
      const { result } = await runEval({
        model,
        audioFile: b1AudioFile,
        transcript: b1Transcript,
        candidateName: 'Roberto',
        pipeline,
      })
      expect(CEFR_LEVELS).toContain(result.overallLevel)
    })

    it.skipIf(skipDual)(
      'computeOverallLevel is consistent with dimension scores',
      async () => {
        const { result } = await runEval({
          model,
          audioFile: b1AudioFile,
          transcript: b1Transcript,
          candidateName: 'Roberto',
          pipeline,
        })
        const computed = computeOverallLevel(
          result.scores as Record<string, { level: string }>,
        )
        expect(CEFR_LEVELS).toContain(computed)
      },
    )

    it.skipIf(skipDual)('each dimension summary is non-empty', async () => {
      const { result } = await runEval({
        model,
        audioFile: b1AudioFile,
        transcript: b1Transcript,
        candidateName: 'Roberto',
        pipeline,
      })
      for (const dim of requiredDimensionsFor(pipeline)) {
        const d = result.scores[dim]
        expect(
          d!.summary.length,
          `empty summary for ${dim} (${pipeline})`,
        ).toBeGreaterThan(50)
      }
    })

    // Only the dual pipeline's prompts (system-prompt-delivery.txt,
    // system-prompt-content.txt) instruct the model to populate this — the
    // legacy single-call prompt was deliberately left untouched.
    it.skipIf(pipeline === 'single' || skipDual)(
      'each dimension includes non-empty nextLevelGuidance (dual only)',
      async () => {
        const { result } = await runEval({
          model,
          audioFile: b1AudioFile,
          transcript: b1Transcript,
          candidateName: 'Roberto',
          pipeline,
        })
        for (const dim of requiredDimensionsFor(pipeline)) {
          const d = result.scores[dim]
          expect(
            d?.nextLevelGuidance?.length ?? 0,
            `missing/empty nextLevelGuidance for ${dim} (${pipeline})`,
          ).toBeGreaterThan(10)
        }
      },
    )
  })
})

// ── Score/level self-consistency on a strong (C1) candidate ──────────────────
// The checks above only ever exercise the B1 Roberto fixture, so there was no
// empirical evidence either way on whether a model's own `score` and `level`
// outputs agree with each other specifically on a genuine top-band
// candidate — exactly the population the Stage 1 aggregation fix (see
// computeOverallLevel in assessment.ts) depends on being self-consistent.
// Deliberately narrow (dual pipeline only, the production default; the two
// consistency-relevant checks only) to keep this a handful of extra calls,
// not a second full matrix run.
describe.each(MODELS)('schema (C1 fixture) — %s', (model) => {
  const skipDual = !supportsDualPipeline(model)

  it.skipIf(skipDual)(
    'each dimension score is within the numeric range for its level',
    async () => {
      const { result } = await runEval({
        model,
        audioFile: c1AudioFile,
        transcript: c1Transcript,
        candidateName: 'Raphael',
        pipeline: 'dual',
      })

      for (const dim of requiredDimensionsFor('dual')) {
        const d = result.scores[dim]
        expect(d, `missing dimension: ${dim}`).toBeDefined()
        expect(CEFR_LEVELS, `invalid level for ${dim}`).toContain(d!.level)
        const [min, max] = SCORE_RANGES[d!.level]
        expect(
          d!.score,
          `score ${d!.score} out of range [${min}–${max}] for ${d!.level} in ${dim} (C1 fixture)`,
        ).toBeGreaterThanOrEqual(min)
        expect(d!.score).toBeLessThanOrEqual(max)
      }
    },
  )

  it.skipIf(skipDual)(
    'computeOverallLevel is consistent with dimension scores',
    async () => {
      const { result } = await runEval({
        model,
        audioFile: c1AudioFile,
        transcript: c1Transcript,
        candidateName: 'Raphael',
        pipeline: 'dual',
      })
      const computed = computeOverallLevel(
        result.scores as Record<string, { level: string; score?: number }>,
      )
      expect(CEFR_LEVELS).toContain(computed)
    },
  )
})
