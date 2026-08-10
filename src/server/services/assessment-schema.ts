import { z } from 'zod'

const cefrLevel = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])

const dimensionScore = z.object({
  level: cefrLevel,
  score: z.number().int().min(0).max(100),
  summary: z.string().min(10),
  // Kept separate from `summary` (rather than folded into its prose) so it
  // can be aggregated deterministically in code across dimensions — see
  // computeNextLevelGuidance in assessment.ts. Optional (not required) so the
  // legacy single-call prompt/schema doesn't need to change to keep
  // validating — only system-prompt-delivery.txt and system-prompt-content.txt
  // are updated to actually populate it.
  nextLevelGuidance: z.string().min(10).optional(),
})

// Mirrors English Coordinator's own Mistake type exactly (see
// ../english-coordinator-1/apps/web/src/lib/mock/types.ts) so results line up
// 1:1 across both repos with no translation layer.
const mistake = z.object({
  // .catch() rather than a hard requirement: on long recordings with many
  // mistakes, the model occasionally returns an empty string for one of
  // these fields on a handful of entries (observed repeatedly past ~30
  // mistakes in one response) — a min(1) failure on any single entry used
  // to fail the entire generateObject call (NoObjectGeneratedError),
  // discarding an otherwise-valid assessment. A placeholder for the one
  // field is far better than losing the whole result. Same reasoning for
  // `type`/`severity`'s .catch() below — models without native Structured
  // Outputs support (see supportsStructuredOutput in assessment.ts) have no
  // server-side enum enforcement and occasionally invent a label outside
  // this closed set.
  type: z
    .enum([
      'Verb tense',
      'Preposition',
      'Article',
      'Word choice',
      'Agreement',
      'False friend',
      'Filler',
      'Pronunciation',
    ])
    .catch('Word choice'),
  said: z.string().min(1).catch('(unspecified)'),
  fix: z.string().min(1).catch('(unspecified)'),
  tip: z.string().min(1).catch('(unspecified)'),
  timeSec: z.number().min(0),
  severity: z.enum(['minor', 'moderate', 'major']).catch('minor'),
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
  mistakes: z.array(mistake),
})

// ── Dual-call pipeline — call 1: delivery ─────────────────────────────────────
// Used by system-prompt-delivery.txt — audio-only: pronunciation, fluency,
// accent, interaction. Mistakes here are limited to audio-only-detectable
// types (Filler, Pronunciation) — see callLLMDual's merge in assessment.ts.

export const deliverySchema = z.object({
  scores: z.object({
    pronunciation: dimensionScore,
    fluency: dimensionScore,
    accent: dimensionScore,
    interaction: dimensionScore,
  }),
  deliverySummary: z.string().min(10),
  mistakes: z.array(mistake),
})

// ── Dual-call pipeline — call 2: content ──────────────────────────────────────
// Used by system-prompt-content.txt — transcript-only: vocabulary, grammar,
// coherence, pragmatics, taskAchievement, professionalCommunication,
// discourseManagement. Mistakes here are limited to transcript-legible
// types — see callLLMDual's merge in assessment.ts.
//
// professionalCommunication/discourseManagement were added from the English
// team's own manual grading rubric (see docs/llm-configuration.md) — they're
// judged from what's said, not acoustics, so they live here rather than in
// deliverySchema. Kept distinct from existing dimensions on purpose:
// `coherence` is about organizing one's own extended speech;
// `discourseManagement` is about managing a multi-turn exchange (referencing
// back, explicit transition markers, staying on track across turns).

export const contentSchema = z.object({
  scores: z.object({
    vocabulary: dimensionScore,
    grammar: dimensionScore,
    coherence: dimensionScore,
    pragmatics: dimensionScore,
    taskAchievement: dimensionScore,
    professionalCommunication: dimensionScore,
    discourseManagement: dimensionScore,
  }),
  contentSummary: z.string().min(10),
  mistakes: z.array(mistake),
})

export type Mistake = z.infer<typeof mistake>
export type SingleAssessment = z.infer<typeof singleAssessmentSchema>
export type DeliveryResult = z.infer<typeof deliverySchema>
export type ContentResult = z.infer<typeof contentSchema>
