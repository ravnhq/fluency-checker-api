import { Search, Loader2, Video, Users, Clock, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useGrainRecordings } from '../hooks/useGrainRecordings'
import type { GrainRecording, GrainRecordingAnalysis } from '../types'

interface GrainRecordingPickerProps {
  selectedId: string | null
  onSelect: (recording: GrainRecording) => void
  enabled: boolean
  analysis?: GrainRecordingAnalysis | null
  analysisLoading?: boolean
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function GrainRecordingPicker({
  selectedId,
  onSelect,
  enabled,
  analysis,
  analysisLoading,
}: GrainRecordingPickerProps) {
  const {
    recordings,
    isLoading,
    error,
    search,
    setSearch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useGrainRecordings(enabled)

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 p-4 text-sm text-red-700 dark:text-red-300">
        {error instanceof Error ? error.message : 'Failed to load recordings'}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
        <Input
          placeholder="Search recordings..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-8 h-9 text-sm"
        />
      </div>

      <div className="max-h-52 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-700">
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-sm text-zinc-500">
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            Loading recordings...
          </div>
        ) : recordings.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-sm text-zinc-500 dark:text-zinc-400">
            <Video className="w-5 h-5 mb-1.5 opacity-50" />
            {search ? 'No recordings match your search' : 'No recordings found'}
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {recordings.map((recording) => {
              const isSelected = selectedId === recording.id
              const showAnalysis = isSelected && analysis

              return (
                <button
                  key={recording.id}
                  type="button"
                  onClick={() => onSelect(recording)}
                  className={cn(
                    'w-full text-left px-3 py-2.5 transition-colors',
                    isSelected
                      ? 'bg-indigo-50 dark:bg-indigo-950 border-l-2 border-indigo-500'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50 border-l-2 border-transparent',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {/* Thumbnail */}
                    <div className="shrink-0 w-[52px] h-[29px] rounded overflow-hidden bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mt-0.5">
                      {recording.thumbnail_url ? (
                        <img
                          src={recording.thumbnail_url}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Video
                          className="w-3.5 h-3.5 text-zinc-400"
                          strokeWidth={1.5}
                        />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {recording.title}
                        </p>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSelected && analysisLoading && (
                            <Loader2 className="w-3 h-3 animate-spin text-zinc-400" />
                          )}
                          {recording.source && (
                            <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
                              {recording.source}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
                        <span className="flex items-center gap-1 shrink-0">
                          <Clock className="w-3 h-3" />
                          {formatDuration(recording.duration_ms)}
                        </span>
                        <span className="shrink-0">
                          {formatDate(recording.start_datetime)}
                        </span>
                        {recording.participants.length > 0 && (
                          <span className="flex items-center gap-1 min-w-0">
                            <Users className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {recording.participants
                                .slice(0, 3)
                                .map((p) => p.name)
                                .join(', ')}
                              {recording.participants.length > 3 &&
                                ` +${recording.participants.length - 3}`}
                            </span>
                          </span>
                        )}
                      </div>

                      {/* Participation breakdown for selected recording */}
                      {showAnalysis && analysis.participation.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {analysis.participation.map((p) => (
                            <div
                              key={p.name}
                              className="flex items-center gap-2"
                            >
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="truncate text-zinc-600 dark:text-zinc-300">
                                    {p.name}
                                  </span>
                                  <span className="shrink-0 font-medium text-zinc-500 dark:text-zinc-400 ml-2">
                                    {p.percentage}%
                                  </span>
                                </div>
                                <div className="h-1 mt-0.5 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-indigo-400 dark:bg-indigo-500 transition-all"
                                    style={{ width: `${p.percentage}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {hasNextPage && (
          <div className="border-t border-zinc-100 dark:border-zinc-800 p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-xs"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage ? (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 mr-1.5" />
              )}
              Load more
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
