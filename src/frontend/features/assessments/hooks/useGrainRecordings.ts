import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import type {
  GrainRecording,
  GrainRecordingFilter,
  GrainRecordingInclude,
  GrainRecordingsResponse,
} from '../types'

const GRAIN_RECORDINGS_KEY = ['grain-recordings'] as const

interface FetchOptions {
  cursor?: string
  filter?: GrainRecordingFilter
  include?: GrainRecordingInclude
}

async function fetchGrainRecordings(
  opts: FetchOptions = {},
): Promise<GrainRecordingsResponse> {
  const body: Record<string, unknown> = {}
  if (opts.cursor) body.cursor = opts.cursor
  if (opts.filter) body.filter = opts.filter
  if (opts.include) body.include = opts.include

  const res = await fetch('/api/grain/recordings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: 'Unknown error' }))
    throw new Error(
      errBody.error ?? `Failed to fetch recordings: ${res.status}`,
    )
  }
  return res.json()
}

export function useGrainRecordings(enabled: boolean) {
  const [search, setSearch] = useState('')

  const {
    data,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: GRAIN_RECORDINGS_KEY,
    queryFn: ({ pageParam }) =>
      fetchGrainRecordings({
        cursor: pageParam,
        include: { participants: true },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor,
    enabled,
  })

  const allRecordings: GrainRecording[] =
    data?.pages.flatMap((page) => page.recordings) ?? []

  const filtered = search
    ? allRecordings.filter((r) => {
        const q = search.toLowerCase()
        if (r.title.toLowerCase().includes(q)) return true
        if (r.participants.some((p) => p.name.toLowerCase().includes(q)))
          return true
        return false
      })
    : allRecordings

  return {
    recordings: filtered,
    allRecordings,
    isLoading,
    error,
    search,
    setSearch,
    fetchNextPage,
    hasNextPage: !!hasNextPage,
    isFetchingNextPage,
  }
}
