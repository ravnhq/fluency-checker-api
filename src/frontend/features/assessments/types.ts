export interface GrainParticipant {
  id: string
  name: string
  scope: string
  email?: string
  confirmed_attendee?: boolean
}

export interface GrainRecording {
  id: string
  title: string
  source: string
  url: string
  media_type: string
  tags: string[]
  start_datetime: string
  end_datetime: string
  duration_ms: number
  participants: GrainParticipant[]
  thumbnail_url?: string
  teams?: { id: string; name: string }[]
  meeting_type?: { id: string; name: string; scope: string }
}

export interface GrainRecordingFilter {
  title_search?: string
  source?: string
  start_datetime?: { gte?: string; lte?: string }
  end_datetime?: { gte?: string; lte?: string }
  participant_ids?: string[]
  team_ids?: string[]
  meeting_type_ids?: string[]
  tag_ids?: string[]
}

export interface GrainRecordingInclude {
  participants?: boolean
  teams?: boolean
  meeting_type?: boolean
  tags?: boolean
}

export interface GrainRecordingsResponse {
  recordings: GrainRecording[]
  cursor?: string
}

export interface GrainParticipantStats {
  name: string
  lines: number
  percentage: number
}

export interface GrainRecordingAnalysis {
  participation: GrainParticipantStats[]
}

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'

export type AssessmentStatus = 'processing' | 'completed' | 'failed'

export interface DimensionScore {
  level: CefrLevel
  score: number
  summary: string
}

// Mirrors English Coordinator's own Mistake type exactly (see
// ../english-coordinator-1/apps/web/src/lib/mock/types.ts).
export type MistakeType =
  | 'Verb tense'
  | 'Preposition'
  | 'Article'
  | 'Word choice'
  | 'Agreement'
  | 'False friend'
  | 'Filler'
  | 'Pronunciation'

export type MistakeSeverity = 'minor' | 'moderate' | 'major'

export interface Mistake {
  type: MistakeType
  said: string
  fix: string
  tip: string
  timeSec: number
  severity: MistakeSeverity
}

export interface AssessmentResult {
  overallLevel: CefrLevel
  confidence?: 'high' | 'medium' | 'low'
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
  mistakes: Mistake[]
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
