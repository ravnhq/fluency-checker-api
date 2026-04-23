import { useState, useMemo } from 'react'
import { Search, ChevronDown, Plus, Languages, X, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import type { Assessment, CefrLevel } from '../types'
import { AssessmentCard } from './AssessmentCard'
import { AssessmentDetail } from './AssessmentDetail'
import { NewAssessmentDialog } from './NewAssessmentDialog'

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

interface AssessmentsDashboardProps {
  assessments: Assessment[]
  isLoading?: boolean
  error?: Error | null
  onCreateAssessment?: (
    data:
      | {
          sourceType: 'upload'
          candidateName: string
          model: string
          pipeline: 'dual' | 'single'
          recording: File
          transcript: string
        }
      | {
          sourceType: 'grain'
          candidateName: string
          model: string
          pipeline: 'dual' | 'single'
          grainRecordingId: string
        },
  ) => Promise<void>
  onDeleteAssessment?: (id: string) => void
  isCreating?: boolean
  uploadProgress?: number | null
  createError?: Error | null
}

export function AssessmentsDashboard({
  assessments,
  isLoading,
  error,
  onCreateAssessment,
  onDeleteAssessment,
  isCreating,
  uploadProgress,
  createError,
}: AssessmentsDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [filterLevel, setFilterLevel] = useState<CefrLevel | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)

  const filteredAssessments = useMemo(() => {
    let result = assessments

    if (searchQuery) {
      const q = searchQuery.toLowerCase()
      result = result.filter((a) => a.candidateName.toLowerCase().includes(q))
    }

    if (filterLevel) {
      result = result.filter((a) => a.result?.overallLevel === filterLevel)
    }

    return result
  }, [assessments, searchQuery, filterLevel])

  const selectedAssessment = selectedId
    ? assessments.find((a) => a.id === selectedId)
    : null

  function handleFilterLevel(level: CefrLevel | null) {
    setFilterLevel(level)
    setFilterOpen(false)
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100">
              Assessments
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              {assessments.length} assessment
              {assessments.length !== 1 ? 's' : ''} &middot;{' '}
              {assessments.filter((a) => a.status === 'completed').length}{' '}
              completed
            </p>
          </div>
          <Button
            onClick={() => setCreateOpen(true)}
            className="bg-indigo-600 hover:bg-indigo-700 text-white self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" strokeWidth={1.5} />
            New Assessment
          </Button>
        </div>

        {/* Upload progress bar — only shown while file is transferring to R2 */}
        {uploadProgress !== null && uploadProgress !== undefined && (
          <div className="mb-4 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950 px-4 py-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                Uploading…
              </span>
              <span className="text-xs tabular-nums text-indigo-500">
                {uploadProgress}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-indigo-100 dark:bg-indigo-900 overflow-hidden">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* Mutation error banner */}
        {createError && !isCreating && (
          <div className="mb-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3">
            <p className="text-xs font-medium text-red-700 dark:text-red-300">
              Assessment failed: {createError.message}
            </p>
          </div>
        )}

        <div className="flex items-center gap-2 mb-5">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400"
              strokeWidth={1.5}
            />
            <input
              type="text"
              placeholder="Search by candidate name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950"
            />
          </div>

          <div className="relative">
            <button
              onClick={() => setFilterOpen(!filterOpen)}
              className={cn(
                'h-9 px-3 rounded-lg border text-sm font-medium flex items-center gap-1.5 transition-colors',
                filterLevel
                  ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                  : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
              )}
            >
              {filterLevel ? (
                <>
                  <span className="font-mono">{filterLevel}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handleFilterLevel(null)
                    }}
                    className="ml-0.5 p-0.5 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              ) : (
                <>
                  CEFR Level
                  <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                </>
              )}
            </button>

            {filterOpen && (
              <div className="absolute top-full mt-1 right-0 z-20 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-lg py-1 min-w-[100px]">
                {CEFR_LEVELS.map((level) => (
                  <button
                    key={level}
                    onClick={() => handleFilterLevel(level)}
                    className={cn(
                      'w-full px-3 py-1.5 text-left text-sm font-mono hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors',
                      filterLevel === level
                        ? 'text-indigo-600 dark:text-indigo-400 font-semibold'
                        : 'text-zinc-700 dark:text-zinc-300',
                    )}
                  >
                    {level}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <Loader2 className="w-8 h-8 text-zinc-400 animate-spin mb-3" />
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Loading assessments...
            </p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-20 px-4">
            <p className="text-sm text-red-600 dark:text-red-400">
              Failed to load assessments: {error.message}
            </p>
          </div>
        ) : filteredAssessments.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredAssessments.map((assessment) => (
              <AssessmentCard
                key={assessment.id}
                assessment={assessment}
                onClick={() => setSelectedId(assessment.id)}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 px-4">
            <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mb-4">
              <Languages
                className="w-7 h-7 text-zinc-400 dark:text-zinc-500"
                strokeWidth={1.5}
              />
            </div>
            {assessments.length === 0 ? (
              <>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
                  No assessments yet
                </h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-4 text-center max-w-xs">
                  Upload an interview recording to generate your first CEFR
                  proficiency assessment.
                </p>
                <Button
                  onClick={() => setCreateOpen(true)}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Plus className="w-4 h-4" strokeWidth={1.5} />
                  New Assessment
                </Button>
              </>
            ) : (
              <>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
                  No matching assessments
                </h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 text-center max-w-xs">
                  Try adjusting your search or filter to find what you're
                  looking for.
                </p>
              </>
            )}
          </div>
        )}
      </div>

      <Sheet
        open={!!selectedAssessment}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
      >
        <SheetContent
          side="right"
          className="w-full sm:max-w-[528px] data-[side=right]:sm:max-w-[528px] p-0 overflow-hidden [&>[data-slot=sheet-close]]:hidden"
        >
          {selectedAssessment && (
            <AssessmentDetail
              assessment={selectedAssessment}
              onClose={() => setSelectedId(null)}
              onDelete={() => {
                onDeleteAssessment?.(selectedAssessment.id)
                setSelectedId(null)
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      <NewAssessmentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSubmit={onCreateAssessment}
      />
    </div>
  )
}
