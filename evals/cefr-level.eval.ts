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
 * Fixtures span the full range (B1/B2/C1/C2/native) so both regression
 * directions are covered: B1/B2 fixtures guard against inflating a mid-level
 * candidate, C1/C2/native fixtures guard against the newer dimensions
 * (professionalCommunication/discourseManagement) or their calibration
 * anchors over-correcting a strong candidate down toward B2.
 *
 * Run with:  pnpm eval
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runEval, computeOverallLevel } from './lib/runner.js'
import { supportsDualPipeline } from '../src/server/services/assessment.js'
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

interface Fixture {
  audioFile: string
  transcriptFile: string
  expectedLevel: CefrLevel
  candidateName: string
  label: string
  /**
   * Which regression direction matters for this fixture, checked in
   * addition to the ±1 tolerance test above. B1/B2 fixtures guard against
   * the historical failure mode (inflating a mid-level candidate to C1+);
   * C1/C2/native fixtures guard against the opposite — a strong candidate's
   * new dimensions (professionalCommunication/discourseManagement) or
   * calibration anchors accidentally dragging them down to B2 or below.
   */
  regressionDirection: 'inflation' | 'deflation'
}

const FIXTURES: Fixture[] = [
  {
    // Real B1 Preliminary for Schools speaking-test candidate (Roberto),
    // official Cambridge English sample video — see evals/README.md.
    audioFile: resolve(FIXTURES_DIR, 'interview-b1.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-b1.txt'),
    expectedLevel: 'B1',
    candidateName: 'Roberto',
    label: 'B1 candidate',
    regressionDirection: 'inflation',
  },
  {
    // Second B1 candidate (Simone) from the same official speaking-test
    // video as the Roberto fixture above — turns spliced from scattered
    // segments across the recording (see evals/README.md).
    audioFile: resolve(FIXTURES_DIR, 'interview-b1-simone.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-b1-simone.txt'),
    expectedLevel: 'B1',
    candidateName: 'Simone',
    label: 'B1 candidate 2',
    regressionDirection: 'inflation',
  },
  {
    // Real B2 First speaking-test candidate (Victoria), official Cambridge
    // English sample video — see evals/README.md.
    audioFile: resolve(FIXTURES_DIR, 'interview-b2.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-b2.txt'),
    expectedLevel: 'B2',
    candidateName: 'Victoria',
    label: 'B2 candidate',
    regressionDirection: 'inflation',
  },
  {
    // Second B2 candidate (Edward) from the same official speaking-test
    // video as the Victoria fixture above — turns spliced from scattered
    // segments across the recording (see evals/README.md).
    audioFile: resolve(FIXTURES_DIR, 'interview-b2-edward.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-b2-edward.txt'),
    expectedLevel: 'B2',
    candidateName: 'Edward',
    label: 'B2 candidate 2',
    regressionDirection: 'inflation',
  },
  {
    // Real C1 Advanced speaking-test candidate (Raphael), official Cambridge
    // English sample video — see evals/README.md.
    audioFile: resolve(FIXTURES_DIR, 'interview-c1.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-c1.txt'),
    expectedLevel: 'C1',
    candidateName: 'Raphael',
    label: 'C1 candidate',
    regressionDirection: 'deflation',
  },
  {
    // Second C1 candidate (Maud) from the same official speaking-test video
    // as the Raphael fixture above — turns spliced from scattered segments
    // across the recording (see evals/README.md).
    audioFile: resolve(FIXTURES_DIR, 'interview-c1-maud.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-c1-maud.txt'),
    expectedLevel: 'C1',
    candidateName: 'Maud',
    label: 'C1 candidate 2',
    regressionDirection: 'deflation',
  },
  {
    // Real C2 Proficiency speaking-test candidate (Rodrigo), official
    // Cambridge English sample video — see evals/README.md.
    audioFile: resolve(FIXTURES_DIR, 'interview-c2.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-c2.txt'),
    expectedLevel: 'C2',
    candidateName: 'Rodrigo',
    label: 'C2 candidate',
    regressionDirection: 'deflation',
  },
  {
    // Second C2 candidate (Ollin) from the same official speaking-test video
    // as the Rodrigo fixture above — turns spliced from scattered segments
    // across the recording (see evals/README.md).
    audioFile: resolve(FIXTURES_DIR, 'interview-c2-ollin.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-c2-ollin.txt'),
    expectedLevel: 'C2',
    candidateName: 'Ollin',
    label: 'C2 candidate 2',
    regressionDirection: 'deflation',
  },
  {
    audioFile: resolve(FIXTURES_DIR, 'interview-native-trimmed.mp4'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-native.txt'),
    expectedLevel: 'C2',
    candidateName: 'Candidate',
    label: 'native speaker',
    regressionDirection: 'deflation',
  },
  {
    audioFile: resolve(FIXTURES_DIR, 'interview-native2-trimmed.mp4'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-native2.txt'),
    expectedLevel: 'C2',
    candidateName: 'Candidate',
    label: 'native speaker 2',
    regressionDirection: 'deflation',
  },
  {
    // Non-native speaker (Obed Diaz) from the same meeting as the 'native
    // speaker' fixture — spliced from his scattered turns across the
    // recording rather than one continuous segment (see evals/README.md).
    audioFile: resolve(FIXTURES_DIR, 'interview-obed-trimmed.mp3'),
    transcriptFile: resolve(FIXTURES_DIR, 'transcript-obed.txt'),
    expectedLevel: 'C1',
    candidateName: 'Candidate',
    label: 'non-native C1+ candidate',
    regressionDirection: 'deflation',
  },
]

describe.each(MODELS)('calibration — %s', (model) => {
  describe.each(VARIANTS)('$label', ({ pipeline, transcriptMode }) => {
    describe.each(FIXTURES)(
      '$label',
      ({
        audioFile,
        transcriptFile,
        expectedLevel,
        candidateName,
        regressionDirection,
      }) => {
        const skipDual = pipeline === 'dual' && !supportsDualPipeline(model)

        it.skipIf(skipDual)(
          `overall level is within ±1 of ${expectedLevel}`,
          async () => {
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
            ) as CefrLevel
            const expectedIdx = cefrIndex(expectedLevel)
            const computedIdx = cefrIndex(computed)

            expect(
              Math.abs(computedIdx - expectedIdx),
              `Expected ~${expectedLevel} but got ${computed} (${model} / ${pipeline}·${transcriptMode})`,
            ).toBeLessThanOrEqual(1)
          },
        )

        const regressionLabel =
          regressionDirection === 'inflation'
            ? 'does not inflate to C1+'
            : 'does not deflate below B2'

        it.skipIf(skipDual)(
          `${regressionLabel} for ${expectedLevel} recording`,
          async () => {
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
            ) as CefrLevel

            if (regressionDirection === 'inflation') {
              expect(
                cefrIndex(computed),
                `Model inflated to ${computed} — regression in ${model} / ${pipeline}·${transcriptMode}`,
              ).toBeLessThanOrEqual(cefrIndex('B2'))
            } else {
              expect(
                cefrIndex(computed),
                `Model deflated to ${computed} — regression in ${model} / ${pipeline}·${transcriptMode}`,
              ).toBeGreaterThanOrEqual(cefrIndex('B2'))
            }
          },
        )
      },
    )
  })
})
