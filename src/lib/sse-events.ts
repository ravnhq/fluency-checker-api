import { z } from 'zod/v4'

const CefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])

const DimensionScoreSchema = z.object({
  level: CefrLevelSchema,
  score: z.number(),
  summary: z.string(),
})

const StructuredAssessmentSchema = z.object({
  overallLevel: CefrLevelSchema,
  scores: z.object({
    vocabulary: DimensionScoreSchema,
    grammar: DimensionScoreSchema,
    fluency: DimensionScoreSchema,
    coherence: DimensionScoreSchema,
    pronunciation: DimensionScoreSchema,
    accent: DimensionScoreSchema,
  }),
  summary: z.string(),
})

export const AssessmentResultSchema = z.object({
  transcript: z.string(),
  assessment: StructuredAssessmentSchema,
  provider: z.string(),
  model: z.string(),
  candidateName: z.string(),
})

export type AssessmentResult = z.infer<typeof AssessmentResultSchema>

export const SSEEventSchema = z.discriminatedUnion('stage', [
  z.object({ stage: z.literal('created'), assessmentId: z.string() }),
  z.object({ stage: z.literal('extracting_audio') }),
  z.object({ stage: z.literal('assessing') }),
  z.object({ stage: z.literal('debug'), message: z.string() }),
  z.object({
    stage: z.literal('done'),
    assessmentId: z.string().optional(),
    result: AssessmentResultSchema,
  }),
])

export const SSEErrorSchema = z.object({ error: z.string() })

export type SSEEvent = z.infer<typeof SSEEventSchema>
export type SSEError = z.infer<typeof SSEErrorSchema>

/** Parse an SSE data line into a validated event or error. Throws on invalid shape. */
export function parseSSEData(json: string): SSEEvent | SSEError {
  const raw = JSON.parse(json)
  if ('error' in raw) return SSEErrorSchema.parse(raw)
  return SSEEventSchema.parse(raw)
}
