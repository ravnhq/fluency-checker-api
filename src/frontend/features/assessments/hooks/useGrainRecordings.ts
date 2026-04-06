import { useState, useEffect } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import type {
  GrainRecording,
  GrainRecordingFilter,
  GrainRecordingInclude,
  GrainRecordingsResponse,
} from '../types'

const GRAIN_RECORDINGS_KEY = 'grain-recordings'
const DEBOUNCE_MS = 300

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

  const baseRecordings: GrainRecording[] =
    base.data?.pages.flatMap((page) => page.recordings) ?? []

  const searchRecordings: GrainRecording[] =
    titleSearch.data?.pages.flatMap((page) => page.recordings) ?? []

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
    recordings = [...localMatches, ...serverOnly]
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
    isFetchingNextPage: base.isFetchingNextPage || titleSearch.isFetchingNextPage,
  }
}
