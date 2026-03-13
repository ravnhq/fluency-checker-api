import { useState, useCallback } from 'react'
import type { Assessment } from '../types'
import { parseSSEData } from '@/lib/sse-events'
import type { SSEEvent } from '@/lib/sse-events'

interface CreateAssessmentData {
  candidateName: string
  provider: string
  model: string
  recording: File
  transcript: string
}

/** Strip SRT/VTT metadata from transcript text */
function stripSubtitleMetadata(text: string, fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase()
  if (ext !== 'srt' && ext !== 'vtt') return text

  return text
    .split('\n')
    .filter((line) => {
      // Remove sequence numbers (standalone digits)
      if (/^\d+$/.test(line.trim())) return false
      // Remove timestamps like "00:00:01,000 --> 00:00:04,000" or "00:00.000 --> 00:00.000"
      if (/-->/.test(line)) return false
      // Remove WEBVTT header and metadata
      if (/^WEBVTT/.test(line.trim())) return false
      if (/^NOTE/.test(line.trim())) return false
      if (/^Kind:/.test(line.trim())) return false
      if (/^Language:/.test(line.trim())) return false
      return true
    })
    .filter((line) => line.trim() !== '')
    .slice(0, 150)
    .join('\n')
}

const MOCK_ASSESSMENTS: Assessment[] = [
  {
    id: 'mock-1',
    candidateName: 'María García',
    provider: 'google',
    model: 'gemini-2.5-pro',
    status: 'completed',
    createdAt: '2026-03-10T14:30:00Z',
    recording: { fileName: 'maria-interview.mp4', hasTranscript: true },
    result: {
      overallLevel: 'B2',
      scores: {
        vocabulary: { level: 'B2', score: 72, summary: 'Good range of vocabulary for professional topics. Occasionally uses less precise words when discussing abstract ideas.' },
        grammar: { level: 'B1', score: 58, summary: 'Generally accurate with simple and complex structures, but makes noticeable errors with conditionals and passive voice.' },
        fluency: { level: 'B2', score: 70, summary: 'Speaks with a fairly even tempo. Some hesitation when searching for words, but maintains communication effectively.' },
        coherence: { level: 'B2', score: 74, summary: 'Ideas are well-organized and easy to follow. Uses connectors naturally to link thoughts.' },
        pronunciation: { level: 'B1', score: 55, summary: 'Generally clear pronunciation, though some vowel sounds and word stress patterns are influenced by L1.' },
      },
      summary: 'María demonstrates solid B2-level English proficiency, particularly strong in coherence and vocabulary. Grammar and pronunciation are slightly weaker areas. Recommended for roles where written communication is primary, with optional speaking support.',
    },
  },
  {
    id: 'mock-2',
    candidateName: 'André Santos',
    provider: 'openai',
    model: 'gpt-4.1',
    status: 'completed',
    createdAt: '2026-03-09T10:15:00Z',
    recording: { fileName: 'andre-call.webm', hasTranscript: true },
    result: {
      overallLevel: 'C1',
      scores: {
        vocabulary: { level: 'C1', score: 85, summary: 'Extensive vocabulary including idiomatic expressions and technical terminology. Rare gaps in less common domains.' },
        grammar: { level: 'C1', score: 82, summary: 'Consistently accurate across complex structures. Minor slips with article usage do not impede understanding.' },
        fluency: { level: 'B2', score: 75, summary: 'Speaks fluently with natural pacing. Occasional self-corrections but recovers quickly without losing coherence.' },
        coherence: { level: 'C1', score: 88, summary: 'Exceptionally well-structured responses. Arguments are clearly developed with effective use of discourse markers.' },
        pronunciation: { level: 'C1', score: 80, summary: 'Clear and natural pronunciation. Intonation patterns are mostly native-like with only slight L1 influence.' },
      },
      summary: 'André shows strong C1-level proficiency across all dimensions. Particularly impressive coherence and vocabulary. Highly recommended for client-facing roles requiring advanced English communication.',
    },
  },
  {
    id: 'mock-3',
    candidateName: 'Yuki Tanaka',
    provider: 'google',
    model: 'gemini-2.5-flash',
    status: 'completed',
    createdAt: '2026-03-08T16:45:00Z',
    recording: { fileName: 'yuki-screen-rec.mp4', hasTranscript: false },
    result: {
      overallLevel: 'A2',
      scores: {
        vocabulary: { level: 'A2', score: 35, summary: 'Basic vocabulary sufficient for simple everyday topics. Struggles with work-specific terminology.' },
        grammar: { level: 'A2', score: 30, summary: 'Uses simple sentence structures. Frequent errors with verb tenses and prepositions.' },
        fluency: { level: 'A2', score: 32, summary: 'Frequent pauses and hesitations. Relies on memorized phrases for familiar topics.' },
        coherence: { level: 'B1', score: 45, summary: 'Can connect simple ideas in sequence. Struggles with more complex argumentation.' },
        pronunciation: { level: 'A2', score: 28, summary: 'Pronunciation requires listener effort. Consonant clusters and certain vowel distinctions are challenging.' },
      },
      summary: 'Yuki is at an A2 level with some B1 elements in coherence. Currently not recommended for roles requiring English communication. Would benefit from structured language training before reassessment.',
    },
  },
  {
    id: 'mock-4',
    candidateName: 'Elena Petrov',
    provider: 'openai',
    model: 'gpt-4o',
    status: 'processing',
    createdAt: '2026-03-12T09:00:00Z',
    recording: { fileName: 'elena-technical.mp3', hasTranscript: true },
    result: null,
  },
  {
    id: 'mock-5',
    candidateName: 'Omar Al-Rashid',
    provider: 'google',
    model: 'gemini-2.5-pro',
    status: 'failed',
    createdAt: '2026-03-11T11:20:00Z',
    recording: { fileName: 'omar-interview.webm', hasTranscript: true },
    result: null,
    error: 'Model returned an invalid response format. Please try again.',
  },
]

export function useAssessments() {
  const [assessments, setAssessments] = useState<Assessment[]>(MOCK_ASSESSMENTS)

  const createAssessment = useCallback(async (data: CreateAssessmentData) => {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()

    // Read transcript from file if it's a File, otherwise use the string
    let transcriptText = data.transcript

    const newAssessment: Assessment = {
      id,
      candidateName: data.candidateName,
      provider: data.provider,
      model: data.model,
      status: 'processing',
      createdAt: now,
      recording: {
        fileName: data.recording.name,
        hasTranscript: !!transcriptText,
      },
      result: null,
    }

    setAssessments((prev) => [newAssessment, ...prev])

    try {
      const formData = new FormData()
      formData.append('file', data.recording)
      formData.append('transcript', transcriptText)
      formData.append('provider', data.provider)
      formData.append('model', data.model)
      formData.append('candidateName', data.candidateName)

      const response = await fetch('/api/assess', {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error('No response body')

      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data:')) continue
          const jsonStr = line.slice(5).trim()
          if (!jsonStr) continue

          const event = parseSSEData(jsonStr)

          if ('error' in event) {
            setAssessments((prev) =>
              prev.map((a) =>
                a.id === id ? { ...a, status: 'failed' as const, error: event.error } : a,
              ),
            )
            return
          }

          const sseEvent = event as SSEEvent
          if (sseEvent.stage === 'done') {
            setAssessments((prev) =>
              prev.map((a) =>
                a.id === id
                  ? {
                      ...a,
                      status: 'completed' as const,
                      result: sseEvent.result.assessment,
                    }
                  : a,
              ),
            )
          }
        }
      }
    } catch (err) {
      setAssessments((prev) =>
        prev.map((a) =>
          a.id === id
            ? {
                ...a,
                status: 'failed' as const,
                error: err instanceof Error ? err.message : 'Assessment failed',
              }
            : a,
        ),
      )
    }
  }, [])

  const deleteAssessment = useCallback((id: string) => {
    setAssessments((prev) => prev.filter((a) => a.id !== id))
  }, [])

  return { assessments, createAssessment, deleteAssessment, stripSubtitleMetadata }
}
