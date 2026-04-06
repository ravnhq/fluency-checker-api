/**
 * Calibration eval — checks that models assign levels consistent with
 * the expected band for each fixture transcript.
 *
 * Tolerance: ±1 CEFR level from the expected band.
 * A B1 transcript that gets scored B2 is a warning; scored C1 is a failure.
 *
 * Run with:  pnpm eval
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runEval, computeOverallLevel } from './lib/runner.js'
import type { CefrLevel } from './lib/runner.js'

const CEFR_ORDER: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

function cefrIndex(level: CefrLevel): number {
  return CEFR_ORDER.indexOf(level)
}

const MODELS = [
  'google/gemini-2.0-flash-001',
  'google/gemini-2.5-flash-preview',
]

const FIXTURES: { file: string; expectedLevel: CefrLevel; label: string }[] = [
  {
    file: 'transcript-b1.txt',
    expectedLevel: 'B1',
    label: 'B1 candidate (Carlos)',
  },
  {
    file: 'transcript-b2.txt',
    expectedLevel: 'B2',
    label: 'B2 candidate (unnamed)',
  },
]

describe.each(MODELS)('calibration — %s', (model) => {
  describe.each(FIXTURES)('$label', ({ file, expectedLevel }) => {
    it(`overall level is within ±1 of ${expectedLevel}`, async () => {
      const transcript = readFileSync(
        resolve(import.meta.dirname, `fixtures/${file}`),
        'utf8',
      )

      const { result } = await runEval({ model, transcript })

      // Use server-side median computation as ground truth
      const computed = computeOverallLevel(
        result.scores as Record<string, { level: string }>,
      )
      const expectedIdx = cefrIndex(expectedLevel)
      const computedIdx = cefrIndex(computed)

      expect(
        Math.abs(computedIdx - expectedIdx),
        `Expected ~${expectedLevel} but got ${computed} (${model})`,
      ).toBeLessThanOrEqual(1)
    })

    it(`does not inflate to C1+ for ${expectedLevel} transcript`, async () => {
      const transcript = readFileSync(
        resolve(import.meta.dirname, `fixtures/${file}`),
        'utf8',
      )

      const { result } = await runEval({ model, transcript })
      const computed = computeOverallLevel(
        result.scores as Record<string, { level: string }>,
      )

      expect(
        cefrIndex(computed),
        `Model inflated score to ${computed} — prompt calibration may have regressed (${model})`,
      ).toBeLessThanOrEqual(cefrIndex('B2'))
    })
  })
})
