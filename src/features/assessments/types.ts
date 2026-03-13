export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'

export type AssessmentStatus = 'processing' | 'completed' | 'failed'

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
  }
  summary: string
}

export interface Assessment {
  id: string
  candidateName: string
  provider: string
  model: string
  status: AssessmentStatus
  createdAt: string
  recording: { fileName: string; hasTranscript: boolean }
  result: AssessmentResult | null
  error?: string
}
