/**
 * Calibration eval — checks that models assign levels consistent with
 * the expected band for each fixture recording.
 *
 * Tests a 2×2 matrix of pipeline variants per model:
 *   pipeline:        'single' | 'dual'
 *   transcriptMode:  'raw'    | 'framed'   (only meaningful for 'single')
 *
 * The dual pipeline always sends audio-only to the delivery call, so
 * transcriptMode has no effect on pronunciation/fluency/accent in that path.
 *
 * Tolerance: ±1 CEFR level from the expected band.
 *
 * Run with:  pnpm eval
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runEval, computeOverallLevel } from './lib/runner.js'
import type { CefrLevel, TranscriptMode, Pipeline } from './lib/runner.js'

const CEFR_ORDER: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

function cefrIndex(level: CefrLevel): number {
  return CEFR_ORDER.indexOf(level)
}

/** Audio-capable models via OpenRouter */
const MODELS = [
  'google/gemini-3-flash-preview',
  'google/gemini-3.1-pro-preview',
  'openai/gpt-audio',
]

/**
 * Pipeline variants to test.
 *
 * single·raw    — old baseline (one call, raw transcript)
 * single·framed — fix #1 applied (one call, ASR-framed transcript)
 * dual          — fix #3: two parallel calls (delivery audio-only + content transcript-only)
 *                 transcriptMode is irrelevant for delivery dimensions in this path.
 */
const VARIANTS: {
  pipeline: Pipeline
  transcriptMode: TranscriptMode
  label: string
}[] = [
  {
    pipeline: 'single',
    transcriptMode: 'raw',
    label: 'single·raw    (baseline)',
  },
  {
    pipeline: 'single',
    transcriptMode: 'framed',
    label: 'single·framed (fix #1)',
  },
  {
    pipeline: 'dual',
    transcriptMode: 'framed',
    label: 'dual          (fix #3)',
  },
]

const FIXTURES_DIR = resolve(import.meta.dirname, 'fixtures')

const FIXTURES: {
  audioFile: string
  transcriptFile: string
  expectedLevel: CefrLevel
  candidateName: string
  label: string
}[] = [
  {
    audioFile: resolve(FIXTURES_DIR, 'interview-b1.mp4'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-b1.txt'),
    expectedLevel: 'B1',
    candidateName: 'Carlos',
    label: 'B1 candidate',
  },
  {
    audioFile: resolve(FIXTURES_DIR, 'interview-b2.mp4'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-b2.txt'),
    expectedLevel: 'B2',
    candidateName: 'Candidate',
    label: 'B2 candidate',
  },
]

describe.each(MODELS)('calibration — %s', (model) => {
  describe.each(VARIANTS)('$label', ({ pipeline, transcriptMode }) => {
    describe.each(FIXTURES)(
      '$label',
      ({ audioFile, transcriptFile, expectedLevel, candidateName }) => {
        it(`overall level is within ±1 of ${expectedLevel}`, async () => {
          const transcript = readFileSync(transcriptFile, 'utf8')

          const { result, audioBytes } = await runEval({
            model,
            audioFile,
            transcript,
            candidateName,
            pipeline,
            transcriptMode,
          })

          console.log(
            `[${model}][${pipeline}·${transcriptMode}] ${expectedLevel} fixture — audio: ${Math.round(audioBytes / 1024)}KB`,
          )

          const computed = computeOverallLevel(
            result.scores as Record<string, { level: string }>,
          )
          const expectedIdx = cefrIndex(expectedLevel)
          const computedIdx = cefrIndex(computed)

          expect(
            Math.abs(computedIdx - expectedIdx),
            `Expected ~${expectedLevel} but got ${computed} (${model} / ${pipeline}·${transcriptMode})`,
          ).toBeLessThanOrEqual(1)
        })

        it(`does not inflate to C1+ for ${expectedLevel} recording`, async () => {
          const transcript = readFileSync(transcriptFile, 'utf8')

          const { result } = await runEval({
            model,
            audioFile,
            transcript,
            candidateName,
            pipeline,
            transcriptMode,
          })

          const computed = computeOverallLevel(
            result.scores as Record<string, { level: string }>,
          )

          expect(
            cefrIndex(computed),
            `Model inflated to ${computed} — regression in ${model} / ${pipeline}·${transcriptMode}`,
          ).toBeLessThanOrEqual(cefrIndex('B2'))
        })
      },
    )
  })
})
