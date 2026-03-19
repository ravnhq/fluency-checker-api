import { useState } from 'react'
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
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)

  const {
    data: assessments = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ASSESSMENTS_KEY,
    queryFn: fetchAssessments,
    refetchInterval: (query) => {
      const data = query.state.data
      if (data?.some((a) => a.status === 'processing')) return 5000
      return false
    },
  })

  const createMutation = useMutation({
    mutationFn: async (data: CreateAssessmentData) => {
      if (data.sourceType === 'grain') {
        const response = await fetch('/api/assess', {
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
              queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
              throw new Error(event.error)
            }

            const sseEvent = event as SSEEvent
            if (sseEvent.stage === 'created' || sseEvent.stage === 'done') {
              queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
            }
          }
        }
      } else {
        // File upload — use XHR for upload progress tracking
        const formData = new FormData()
        formData.append('file', data.recording)
        formData.append('transcript', data.transcript)
        formData.append('provider', data.provider)
        formData.append('model', data.model)
        formData.append('candidateName', data.candidateName)

        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest()
          let processedLength = 0
          let buffer = ''

          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
              setUploadProgress(Math.round((e.loaded / e.total) * 100))
            }
          }

          xhr.upload.onload = () => {
            // Upload phase complete — server is now processing
            setUploadProgress(null)
          }

          xhr.onreadystatechange = () => {
            // readyState 3 = LOADING: process incremental SSE chunks
            if (xhr.readyState < 3) return

            const newText = xhr.responseText.slice(processedLength)
            processedLength = xhr.responseText.length
            if (!newText) return

            buffer += newText
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''

            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              const jsonStr = line.slice(5).trim()
              if (!jsonStr) continue

              try {
                const event = parseSSEData(jsonStr)

                if ('error' in event) {
                  queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
                  reject(new Error(event.error))
                  return
                }

                const sseEvent = event as SSEEvent
                if (sseEvent.stage === 'created' || sseEvent.stage === 'done') {
                  queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
                }
              } catch {
                // ignore JSON parse errors on partial chunks
              }
            }
          }

          xhr.onload = () => {
            setUploadProgress(null)
            resolve()
          }

          xhr.onerror = () => {
            setUploadProgress(null)
            reject(new Error('Upload failed'))
          }

          xhr.open('POST', '/api/assess')
          xhr.send(formData)
        })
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
    uploadProgress,
    deleteAssessment: deleteMutation.mutate,
    isDeleting: deleteMutation.isPending,
  }
}
