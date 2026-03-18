import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Assessment } from '../types'
import { parseSSEData } from '@/lib/sse-events'
import type { SSEEvent } from '@/lib/sse-events'

interface AssessmentListResponse {
  data: Assessment[]
  total: number
}

interface UploadAssessmentData {
  sourceType: 'upload'
  candidateName: string
  provider: string
  model: string
  recording: File
  transcript: string
}

interface GrainAssessmentData {
  sourceType: 'grain'
  candidateName: string
  provider: string
  model: string
  grainRecordingId: string
}

type CreateAssessmentData = UploadAssessmentData | GrainAssessmentData

const ASSESSMENTS_KEY = ['assessments'] as const

async function fetchAssessments(): Promise<Assessment[]> {
  const res = await fetch('/api/assessments')
  if (!res.ok) throw new Error(`Failed to fetch assessments: ${res.status}`)
  const json: AssessmentListResponse = await res.json()
  return json.data
}

async function deleteAssessmentApi(id: string): Promise<void> {
  const res = await fetch(`/api/assessments/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to delete assessment: ${res.status}`)
}

export function useAssessments() {
  const queryClient = useQueryClient()

  const {
    data: assessments = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ASSESSMENTS_KEY,
    queryFn: fetchAssessments,
    refetchInterval: (query) => {
      // Poll every 5s if any assessment is still processing
      const data = query.state.data
      if (data?.some((a) => a.status === 'processing')) return 5000
      return false
    },
  })

  const createMutation = useMutation({
    mutationFn: async (data: CreateAssessmentData) => {
      let response: Response

      if (data.sourceType === 'grain') {
        response = await fetch('/api/assess', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceType: 'grain',
            grainRecordingId: data.grainRecordingId,
            provider: data.provider,
            model: data.model,
            candidateName: data.candidateName,
          }),
        })
      } else {
        const formData = new FormData()
        formData.append('file', data.recording)
        formData.append('transcript', data.transcript)
        formData.append('provider', data.provider)
        formData.append('model', data.model)
        formData.append('candidateName', data.candidateName)

        response = await fetch('/api/assess', {
          method: 'POST',
          body: formData,
        })
      }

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
            // Invalidate to pick up the failed status from DB
            queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
            throw new Error(event.error)
          }

          const sseEvent = event as SSEEvent
          if (sseEvent.stage === 'created') {
            // Invalidate to pick up the new processing row
            queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
          }

          if (sseEvent.stage === 'done') {
            // Invalidate to pick up the completed result from DB
            queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
          }
        }
      }
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteAssessmentApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
    },
  })

  return {
    assessments,
    isLoading,
    error,
    createAssessment: createMutation.mutateAsync,
    isCreating: createMutation.isPending,
    deleteAssessment: deleteMutation.mutate,
    isDeleting: deleteMutation.isPending,
  }
}
