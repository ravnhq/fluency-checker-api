import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Assessment } from '../types'
import { parseSSEData } from '@/lib/sse-events'
import { resolveContentType } from '@/lib/resolve-content-type'

interface AssessmentListResponse {
  data: Assessment[]
  total: number
}

interface UploadAssessmentData {
  sourceType: 'upload'
  candidateName: string
  model: string
  pipeline: 'dual' | 'single'
  recording: File
  transcript: string
}

interface GrainAssessmentData {
  sourceType: 'grain'
  candidateName: string
  model: string
  pipeline: 'dual' | 'single'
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
        const response = await fetch('/api/assess/grain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            grainRecordingId: data.grainRecordingId,
            model: data.model,
            candidateName: data.candidateName,
            pipeline: data.pipeline,
          }),
        })

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`)
        }

        const reader = response.body?.getReader()
        if (!reader) throw new Error('No response body')

        const decoder = new TextDecoder()
        let buffer = ''

        for (;;) {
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

            const sseEvent = event
            if (sseEvent.stage === 'created' || sseEvent.stage === 'done') {
              queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
            }
          }
        }
      } else {
        // 3-step R2 upload flow:
        // 1. Get presigned URL from server
        // 2. Upload file directly to R2 (with progress tracking)
        // 3. Start assessment via JSON POST (tiny payload, no file)

        const file = data.recording
        const contentType = resolveContentType(file)
        if (!contentType) {
          throw new Error(
            `Cannot determine file type for "${file.name}". Please use a supported audio or video format.`,
          )
        }

        // Step 1: Get presigned URL
        setUploadProgress(0)
        const params = new URLSearchParams({
          fileName: file.name,
          contentType,
          fileSize: String(file.size),
        })
        const urlRes = await fetch(`/api/upload-url?${params}`)
        if (!urlRes.ok) {
          const err = await urlRes
            .json()
            .catch(() => ({ error: 'Failed to get upload URL' }))
          throw new Error(
            (err as { error?: string }).error ?? `HTTP ${urlRes.status}`,
          )
        }
        const { uploadUrl, objectKey } = (await urlRes.json()) as {
          uploadUrl: string
          objectKey: string
        }

        // Step 2: Upload to R2 via XHR (for progress tracking)
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest()

          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
              setUploadProgress(Math.round((e.loaded / e.total) * 100))
            }
          }

          xhr.upload.onload = () => {
            setUploadProgress(null)
          }

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve()
            } else {
              const detail = xhr.responseText
                ? ` — ${xhr.responseText.slice(0, 300)}`
                : ''
              reject(new Error(`R2 upload failed: ${xhr.status}${detail}`))
            }
          }

          xhr.onerror = () => {
            setUploadProgress(null)
            reject(new Error('Upload to storage failed'))
          }

          xhr.open('PUT', uploadUrl)
          xhr.setRequestHeader('Content-Type', contentType)
          xhr.send(file)
        })

        // Step 3: Start assessment (SSE via fetch)
        const response = await fetch('/api/assess/r2', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            objectKey,
            originalFileName: file.name,
            contentType,
            transcript: data.transcript,
            model: data.model,
            candidateName: data.candidateName,
            pipeline: data.pipeline,
          }),
        })

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`)
        }

        const reader = response.body?.getReader()
        if (!reader) throw new Error('No response body')

        const decoder = new TextDecoder()
        let buffer = ''

        for (;;) {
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

            const sseEvent = event
            if (sseEvent.stage === 'created' || sseEvent.stage === 'done') {
              queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY })
            }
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
    createError: createMutation.error,
    uploadProgress,
    deleteAssessment: deleteMutation.mutate,
    isDeleting: deleteMutation.isPending,
  }
}
