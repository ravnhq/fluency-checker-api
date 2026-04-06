/**
 * Thin eval runner — calls OpenRouter with the production system prompt
 * and returns the parsed AssessmentResult.
 *
 * Keeps evals completely isolated from the server infrastructure (no DB,
 * no R2, no ffmpeg). Audio-based dimensions (pronunciation, fluency, accent)
 * are assessed from the transcript alone in this mode — sufficient for
 * testing prompt calibration and schema conformance.
 */
import { generateText } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { buildSystemPrompt } from '../../src/server/services/prompt.js'

const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type CefrLevel = (typeof CEFR_ORDER)[number]

export interface DimensionScore {
  level: CefrLevel
  score: number
  summary: string
}

export interface AssessmentResult {
  overallLevel: CefrLevel
  scores: {
    vocabulary: DimensionScore
    grammar: DimensionScore
    fluency: DimensionScore
    coherence: DimensionScore
    pronunciation: DimensionScore
    accent: DimensionScore
    interaction?: DimensionScore
    pragmatics?: DimensionScore
    taskAchievement?: DimensionScore
  }
  summary: string
}

/** Strip markdown fences and extract JSON from an LLM response. */
export function extractJSON(text: string): unknown {
  const tagMatch = text.match(/<assessment>([\s\S]*?)<\/assessment>/)
  const raw = tagMatch ? tagMatch[1].trim() : text.trim()
  const fenceMatch = raw.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/m)
  const jsonStr = fenceMatch ? fenceMatch[1].trim() : raw
  // In evals, a parse failure is meaningful signal — no repair fallback.
  return JSON.parse(jsonStr)
}

/** Compute overall CEFR level as the median of dimension levels (conservative). */
export function computeOverallLevel(
  scores: Record<string, { level: string } | undefined>,
): CefrLevel {
  const levels = Object.values(scores)
    .filter(
      (s): s is { level: string } => s != null && typeof s.level === 'string',
    )
    .map((s) => CEFR_ORDER.indexOf(s.level as CefrLevel))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b)

  if (levels.length === 0) return 'B1'
  const mid = Math.floor(levels.length / 2)
  const medianIdx =
    levels.length % 2 === 1
      ? levels[mid]
      : Math.min(levels[mid - 1], levels[mid])
  return CEFR_ORDER[medianIdx]
}

/** Score ranges that must be respected per CEFR level. */
export const SCORE_RANGES: Record<CefrLevel, [number, number]> = {
  A1: [5, 19],
  A2: [20, 39],
  B1: [40, 59],
  B2: [60, 74],
  C1: [75, 89],
  C2: [90, 100],
}

export interface RunEvalOpts {
  model: string
  transcript: string
  candidateName?: string
}

/**
 * Run a single eval against one model and transcript.
 * Returns the parsed AssessmentResult and the raw LLM response text.
 */
export async function runEval(
  opts: RunEvalOpts,
): Promise<{ result: AssessmentResult; raw: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set')

  const openrouter = createOpenRouter({ apiKey })
  const systemPrompt = buildSystemPrompt(opts.candidateName ?? 'Candidate')

  const { text } = await generateText({
    model: openrouter(opts.model),
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Transcript:\n${opts.transcript}`,
      },
    ],
  })

  const parsed = extractJSON(text) as AssessmentResult
  return { result: parsed, raw: text }
}
