import { useState, useEffect } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import type {
  GrainRecording,
  GrainRecordingInclude,
  GrainRecordingsResponse,
} from '../types'

const GRAIN_RECORDINGS_KEY = 'grain-recordings'
const DEBOUNCE_MS = 300

interface FetchOptions {
  cursor?: string
  filter?: Record<string, unknown>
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

function useDebouncedValue(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return debounced
}

export function useGrainRecordings(enabled: boolean) {
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, DEBOUNCE_MS)

  // Base query — always loaded, used for local participant-name filtering
  const base = useInfiniteQuery({
    queryKey: [GRAIN_RECORDINGS_KEY],
    queryFn: ({ pageParam }) =>
      fetchGrainRecordings({
        cursor: pageParam,
        include: { participants: true },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor,
    enabled,
  })

  // Server-side title search — only runs when there's a search term
  const titleSearch = useInfiniteQuery({
    queryKey: [GRAIN_RECORDINGS_KEY, 'search', debouncedSearch],
    queryFn: ({ pageParam }) =>
      fetchGrainRecordings({
        cursor: pageParam,
        filter: { title_search: debouncedSearch },
        include: { participants: true },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor,
    enabled: enabled && !!debouncedSearch,
  })

  const now = Date.now()

  // A recording is "done" when:
  //   1. start_datetime is in the past
  //   2. duration_ms > 0 (something was actually recorded)
  //   3. end_datetime, if present, is also in the past
  function isRecorded(r: GrainRecording): boolean {
    if (!r.start_datetime) return false
    if (new Date(r.start_datetime).getTime() > now) return false
    if (r.duration_ms <= 0) return false
    if (r.end_datetime && new Date(r.end_datetime).getTime() > now) return false
    return true
  }

  function byDateDesc(a: GrainRecording, b: GrainRecording): number {
    return (
      new Date(b.start_datetime).getTime() -
      new Date(a.start_datetime).getTime()
    )
  }

  const baseRecordings: GrainRecording[] = (
    base.data?.pages.flatMap((page) => page.recordings) ?? []
  )
    .filter(isRecorded)
    .sort(byDateDesc)

  const searchRecordings: GrainRecording[] = (
    titleSearch.data?.pages.flatMap((page) => page.recordings) ?? []
  )
    .filter(isRecorded)
    .sort(byDateDesc)

  let recordings: GrainRecording[]
  if (!search) {
    recordings = baseRecordings
  } else {
    // Local filter on base data for participant names
    const q = search.toLowerCase()
    const localMatches = baseRecordings.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.participants.some((p) => p.name.toLowerCase().includes(q)),
    )

    // Merge with server-side title matches, deduplicate by id
    const seen = new Set(localMatches.map((r) => r.id))
    const serverOnly = searchRecordings.filter((r) => !seen.has(r.id))
    recordings = [...localMatches, ...serverOnly].sort(byDateDesc)
  }

  return {
    recordings,
    isLoading: base.isLoading || (!!debouncedSearch && titleSearch.isLoading),
    error: base.error ?? titleSearch.error,
    search,
    setSearch,
    fetchNextPage: search ? titleSearch.fetchNextPage : base.fetchNextPage,
    hasNextPage: search
      ? !!(titleSearch.hasNextPage || base.hasNextPage)
      : !!base.hasNextPage,
    isFetchingNextPage:
      base.isFetchingNextPage || titleSearch.isFetchingNextPage,
  }
}
