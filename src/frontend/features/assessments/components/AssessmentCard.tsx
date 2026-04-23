import { cn } from '@/lib/utils'
import {
  Clock,
  AlertCircle,
  Loader2,
  FileAudio,
  AlertTriangle,
} from 'lucide-react'
import type { Assessment } from '../types'
import { CefrBadge } from './CefrBadge'

interface AssessmentCardProps {
  assessment: Assessment
  onClick?: () => void
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function AssessmentCard({ assessment, onClick }: AssessmentCardProps) {
  const isProcessing = assessment.status === 'processing'
  const isFailed = assessment.status === 'failed'

  return (
    <button
      onClick={onClick}
      className={cn(
        'group w-full text-left rounded-xl border bg-white dark:bg-zinc-900 p-4 transition-all duration-200',
        'hover:shadow-md hover:border-indigo-200 dark:hover:border-indigo-800 hover:-translate-y-0.5',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950',
        isFailed
          ? 'border-red-200 dark:border-red-900'
          : 'border-zinc-200 dark:border-zinc-800',
      )}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate text-[15px]">
            {assessment.candidateName}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
            {assessment.provider} &middot; {assessment.model}
          </p>
        </div>
        {assessment.result ? (
          <div className="flex items-center gap-1.5 shrink-0">
            {(assessment.result.confidence === 'low' ||
              assessment.result.confidence === 'medium') && (
              <span
                title={
                  assessment.result.confidence === 'low'
                    ? 'Low confidence — human review recommended'
                    : 'Mixed signals across dimensions'
                }
                className={cn(
                  'inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border',
                  assessment.result.confidence === 'low'
                    ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950 border-amber-200 dark:border-amber-800'
                    : 'text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700',
                )}
              >
                <AlertTriangle className="w-2.5 h-2.5" strokeWidth={2} />
                {assessment.result.confidence === 'low' ? 'Review' : 'Mixed'}
              </span>
            )}
            <CefrBadge level={assessment.result.overallLevel} size="md" />
          </div>
        ) : isProcessing ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-2 py-1 rounded-md border border-indigo-100 dark:border-indigo-900">
            <Loader2 className="w-3 h-3 animate-spin" />
            Processing
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950 px-2 py-1 rounded-md border border-red-100 dark:border-red-900">
            <AlertCircle className="w-3 h-3" />
            Failed
          </span>
        )}
      </div>

      {assessment.result &&
        (() => {
          const dims = Object.values(assessment.result.scores)
          const avg = Math.round(
            dims.reduce((sum, d) => sum + d.score, 0) / dims.length,
          )
          return (
            <div className="mb-3 flex items-center gap-2">
              <div className="flex-1 h-1.5 rounded-full overflow-hidden bg-zinc-100 dark:bg-zinc-800">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    avg >= 80
                      ? 'bg-teal-400 dark:bg-teal-500'
                      : avg >= 60
                        ? 'bg-indigo-400 dark:bg-indigo-500'
                        : avg >= 40
                          ? 'bg-amber-400 dark:bg-amber-500'
                          : 'bg-orange-400 dark:bg-orange-500',
                  )}
                  style={{ width: `${avg}%` }}
                />
              </div>
              <span
                className={cn(
                  'text-xs font-medium tabular-nums shrink-0',
                  avg >= 80
                    ? 'text-teal-600 dark:text-teal-400'
                    : avg >= 60
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : avg >= 40
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-orange-600 dark:text-orange-400',
                )}
              >
                {avg}/100
              </span>
            </div>
          )
        })()}

      {isFailed && assessment.error && (
        <p className="text-xs text-red-600 dark:text-red-400 mb-3 line-clamp-2">
          {assessment.error}
        </p>
      )}

      <div className="flex items-center gap-3 text-xs text-zinc-400 dark:text-zinc-500">
        <span className="flex items-center gap-1">
          <Clock className="w-3 h-3" strokeWidth={1.5} />
          {formatDate(assessment.createdAt)}
        </span>
        <span className="flex items-center gap-1">
          <FileAudio className="w-3.5 h-3.5" strokeWidth={1.5} />
          {assessment.recording.fileName}
        </span>
      </div>
    </button>
  )
}
