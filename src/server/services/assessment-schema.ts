import { z } from 'zod'

const cefrLevel = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])

const dimensionScore = z.object({
  level: cefrLevel,
  score: z.number().int().min(0).max(100),
  summary: z.string().min(10),
})

// ── Single-call pipeline ──────────────────────────────────────────────────────
// Used by system-prompt.txt — all 9 dimensions in one response.

export const singleAssessmentSchema = z.object({
  overallLevel: cefrLevel,
  scores: z.object({
    vocabulary: dimensionScore,
    grammar: dimensionScore,
    fluency: dimensionScore,
    coherence: dimensionScore,
    pronunciation: dimensionScore,
    accent: dimensionScore,
    interaction: dimensionScore,
    pragmatics: dimensionScore,
    taskAchievement: dimensionScore,
  }),
  summary: z.string().min(10),
})

// ── Dual-call pipeline — call 1: delivery ─────────────────────────────────────
// Used by system-prompt-delivery.txt — audio-only: pronunciation, fluency,
// accent, interaction.

export const deliverySchema = z.object({
  scores: z.object({
    pronunciation: dimensionScore,
    fluency: dimensionScore,
    accent: dimensionScore,
    interaction: dimensionScore,
  }),
  deliverySummary: z.string().min(10),
})

// ── Dual-call pipeline — call 2: content ──────────────────────────────────────
// Used by system-prompt-content.txt — transcript-only: vocabulary, grammar,
// coherence, pragmatics, taskAchievement.

export const contentSchema = z.object({
  scores: z.object({
    vocabulary: dimensionScore,
    grammar: dimensionScore,
    coherence: dimensionScore,
    pragmatics: dimensionScore,
    taskAchievement: dimensionScore,
  }),
  contentSummary: z.string().min(10),
})

export type SingleAssessment = z.infer<typeof singleAssessmentSchema>
export type DeliveryResult = z.infer<typeof deliverySchema>
export type ContentResult = z.infer<typeof contentSchema>
