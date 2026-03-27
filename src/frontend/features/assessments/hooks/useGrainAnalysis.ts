import { useQuery } from '@tanstack/react-query'
import type { GrainRecordingAnalysis } from '../types'

async function fetchAnalysis(
  recordingId: string,
): Promise<GrainRecordingAnalysis> {
  const res = await fetch(`/api/grain/recordings/${recordingId}/analysis`)
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: 'Unknown error' }))
    throw new Error(body.error ?? `Failed to fetch analysis: ${res.status}`)
  }
  return res.json()
}

export function useGrainAnalysis(recordingId: string | null) {
  return useQuery({
    queryKey: ['grain-analysis', recordingId],
    queryFn: () => fetchAnalysis(recordingId!),
    enabled: !!recordingId,
    staleTime: 5 * 60 * 1000, // cache 5 min — transcript doesn't change
  })
}
