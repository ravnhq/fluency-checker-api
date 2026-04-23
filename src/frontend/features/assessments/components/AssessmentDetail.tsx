import { X, Trash2, FileAudio, Clock, Cpu, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type { Assessment } from '../types'
import { CefrBadge } from './CefrBadge'
import { ScoreBar } from './ScoreBar'

interface AssessmentDetailProps {
  assessment: Assessment
  onClose?: () => void
  onDelete?: () => void
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function AssessmentDetail({
  assessment,
  onClose,
  onDelete,
}: AssessmentDetailProps) {
  const result = assessment.result

  return (
    <div className="h-full flex flex-col bg-white dark:bg-zinc-950">
      {/* Header */}
      <div className="shrink-0 border-b border-zinc-200 dark:border-zinc-800 px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {assessment.candidateName}
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              {assessment.provider} &middot; {assessment.model}
            </p>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 p-1 rounded-md text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex items-center gap-2 mt-3">
          <div className="flex-1" />
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            Delete
          </Button>
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto">
        {result ? (
          <div className="px-5 py-5 space-y-6">
            <div className="flex items-center gap-4 p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-100 dark:border-zinc-800">
              <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-indigo-500 to-teal-500 flex items-center justify-center">
                <span className="text-2xl font-mono font-bold text-white">
                  {result.overallLevel}
                </span>
              </div>
              <div>
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                  Overall CEFR Level
                </p>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 mt-1">
                  {result.overallLevel.startsWith('A')
                    ? 'Basic User'
                    : result.overallLevel.startsWith('B')
                      ? 'Independent User'
                      : 'Proficient User'}
                </p>
              </div>
            </div>

            {/* Confidence / review banner */}
            {(result.confidence === 'low' ||
              result.confidence === 'medium') && (
              <div
                className={cn(
                  'rounded-xl border px-4 py-3 flex gap-3',
                  result.confidence === 'low'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                    : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800',
                )}
              >
                <AlertTriangle
                  className={cn(
                    'w-4 h-4 shrink-0 mt-0.5',
                    result.confidence === 'low'
                      ? 'text-amber-500 dark:text-amber-400'
                      : 'text-zinc-400',
                  )}
                  strokeWidth={1.5}
                />
                <div className="space-y-1 min-w-0">
                  <p
                    className={cn(
                      'text-xs font-semibold',
                      result.confidence === 'low'
                        ? 'text-amber-800 dark:text-amber-300'
                        : 'text-zinc-600 dark:text-zinc-400',
                    )}
                  >
                    {result.confidence === 'low'
                      ? 'Human review recommended'
                      : 'Mixed signals across dimensions'}
                  </p>
                  <p
                    className={cn(
                      'text-xs leading-relaxed',
                      result.confidence === 'low'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-zinc-500 dark:text-zinc-500',
                    )}
                  >
                    {result.confidence === 'low' ? (
                      result.overallLevel === 'B1' ||
                      result.overallLevel === 'B2' ? (
                        <>
                          The B1/B2 boundary is the hardest for automated
                          scoring — published accuracy at this level is ~68%. A
                          certified assessor should confirm before using this
                          result in a hiring decision.
                        </>
                      ) : (
                        <>
                          Dimension scores span 3+ CEFR levels, indicating the
                          model found inconsistent evidence. The overall level
                          may not reliably represent the candidate. A human
                          review is advised.
                        </>
                      )
                    ) : (
                      <>
                        Dimension scores span 2 CEFR levels. The overall level
                        is a reasonable estimate but individual dimensions vary
                        — read the detailed notes before drawing conclusions.
                      </>
                    )}
                  </p>
                </div>
              </div>
            )}

            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
                Proficiency Breakdown
              </h3>
              <div className="space-y-3">
                {Object.entries(result.scores).map(([key, dim]) => (
                  <ScoreBar
                    key={key}
                    label={key}
                    score={dim.score}
                    level={dim.level}
                  />
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                Summary
              </h3>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {result.summary}
              </p>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
                Detailed Notes
              </h3>
              <div className="space-y-3">
                {Object.entries(result.scores).map(([key, dim]) => (
                  <div
                    key={key}
                    className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-100 dark:border-zinc-800"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200 capitalize">
                        {key}
                      </span>
                      <CefrBadge level={dim.level} size="sm" />
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {dim.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="px-5 py-8 text-center">
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {assessment.status === 'processing'
                ? 'Assessment is being generated...'
                : 'Assessment could not be completed.'}
            </p>
            {assessment.error && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                {assessment.error}
              </p>
            )}
          </div>
        )}

        <div className="px-5 py-4 border-t border-zinc-100 dark:border-zinc-800">
          <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">
            Details
          </h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
              <FileAudio className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="truncate">{assessment.recording.fileName}</span>
            </div>
            <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
              <Cpu className="w-3.5 h-3.5" strokeWidth={1.5} />
              {assessment.provider}
            </div>
            <div
              className={cn(
                'flex items-center gap-1.5',
                assessment.recording.hasTranscript
                  ? 'text-teal-600 dark:text-teal-400'
                  : 'text-zinc-400 dark:text-zinc-500',
              )}
            >
              <span>
                {assessment.recording.hasTranscript
                  ? 'Transcript attached'
                  : 'No transcript'}
              </span>
            </div>
          </div>
          <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-2">
            <Clock className="w-3 h-3 inline mr-1" strokeWidth={1.5} />
            Created {formatDate(assessment.createdAt)}
          </p>
        </div>
      </div>
    </div>
  )
}
