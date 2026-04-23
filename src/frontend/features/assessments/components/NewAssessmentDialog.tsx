import { useState, useRef } from 'react'
import { useForm, Controller } from 'react-hook-form'
import {
  Upload,
  FileText,
  Plus,
  ChevronsUpDown,
  Check,
  Search,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { DEFAULT_MODEL } from '@/lib/model-config'
import type { ModelInfo } from '@/lib/model-config'
import { useModels } from '@/hooks/useModels'
import { useSettings } from '@/features/settings/hooks/useSettings'
import { useGrainAnalysis } from '../hooks/useGrainAnalysis'
import { GrainRecordingPicker } from './GrainRecordingPicker'
import type { GrainRecording, GrainRecordingAnalysis } from '../types'

const MAX_FILE_SIZE_MB = 200
const MAX_FILE_SIZE = MAX_FILE_SIZE_MB * 1024 * 1024

type SourceType = 'upload' | 'grain'

type PipelineMode = 'dual' | 'single'

interface AssessmentFormValues {
  source: SourceType
  candidateName: string
  model: string
  pipeline: PipelineMode
  recordingFile: File | null
  transcriptMode: 'file' | 'paste'
  transcriptFile: File | null
  transcriptText: string
  selectedGrainRecording: GrainRecording | null
}

const defaultValues: AssessmentFormValues = {
  source: 'upload',
  candidateName: '',
  model: DEFAULT_MODEL,
  pipeline: 'dual',
  recordingFile: null,
  transcriptMode: 'file',
  transcriptFile: null,
  transcriptText: '',
  selectedGrainRecording: null,
}

interface UploadSubmitData {
  sourceType: 'upload'
  candidateName: string
  model: string
  pipeline: PipelineMode
  recording: File
  transcript: string
}

interface GrainSubmitData {
  sourceType: 'grain'
  candidateName: string
  model: string
  pipeline: PipelineMode
  grainRecordingId: string
}

type SubmitData = UploadSubmitData | GrainSubmitData

interface NewAssessmentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit?: (data: SubmitData) => Promise<void>
}

function ParticipantPicker({
  participants,
  value,
  onChange,
  analysis,
}: {
  participants: GrainRecording['participants']
  value: string
  onChange: (name: string) => void
  analysis?: GrainRecordingAnalysis | null
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const filtered = search
    ? participants.filter((p) =>
        p.name.toLowerCase().includes(search.toLowerCase()),
      )
    : participants

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex h-9 w-full items-center justify-between rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-sm transition-colors',
            value ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-400',
            open &&
              'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-zinc-950',
          )}
        >
          <span className="truncate">{value || 'Select participant...'}</span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 text-zinc-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) p-0 gap-0"
        align="start"
        side="bottom"
        collisionPadding={8}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          inputRef.current?.focus()
        }}
      >
        <div className="flex items-center gap-2 px-2.5 py-1.5 shrink-0">
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <input
            ref={inputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search participants..."
            className="w-full border-0 bg-transparent py-0.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
          />
        </div>
        <div
          className="overflow-y-auto border-t border-zinc-100 dark:border-zinc-800 max-h-[200px]"
          onWheel={(e) => e.stopPropagation()}
        >
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-xs text-zinc-500">
              No participants found
            </p>
          ) : (
            filtered.map((p) => {
              const stats = analysis?.participation.find(
                (s) => s.name === p.name,
              )
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onChange(p.name)
                    setSearch('')
                    setOpen(false)
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-1.5 text-sm transition-colors',
                    p.name === value
                      ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                      : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                  )}
                >
                  <Check
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      p.name === value ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <span className="truncate">{p.name}</span>
                  <span className="ml-auto flex items-center gap-2 shrink-0">
                    {stats && (
                      <span className="text-[11px] font-medium tabular-nums text-zinc-500 dark:text-zinc-400">
                        {stats.percentage}%
                      </span>
                    )}
                    {p.email && (
                      <span className="truncate text-xs text-zinc-400 max-w-[120px]">
                        {p.email}
                      </span>
                    )}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function ModelPicker({
  models,
  value,
  onChange,
}: {
  models: ModelInfo[]
  value: string
  onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const selectedModel = models.find((m) => m.id === value)

  const filtered = search
    ? models.filter(
        (m) =>
          m.name.toLowerCase().includes(search.toLowerCase()) ||
          m.id.toLowerCase().includes(search.toLowerCase()),
      )
    : models

  // Group filtered models by vendor
  const grouped = filtered.reduce<Record<string, ModelInfo[]>>((acc, m) => {
    const vendor = m.id.split('/')[0] ?? 'other'
    const label = vendor.charAt(0).toUpperCase() + vendor.slice(1)
    const group = acc[label] as ModelInfo[] | undefined
    if (group) {
      group.push(m)
    } else {
      acc[label] = [m]
    }
    return acc
  }, {})

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex h-9 w-full items-center justify-between rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-sm transition-colors',
            selectedModel
              ? 'text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-400',
            open &&
              'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-zinc-950',
          )}
        >
          <span className="truncate">
            {selectedModel?.name ?? 'Select model...'}
          </span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 text-zinc-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) p-0 gap-0"
        align="start"
        side="bottom"
        collisionPadding={8}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          inputRef.current?.focus()
        }}
      >
        <div className="flex items-center gap-2 px-2.5 py-1.5 shrink-0">
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <input
            ref={inputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search models..."
            className="w-full border-0 bg-transparent py-0.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
          />
        </div>
        <div
          className="overflow-y-auto border-t border-zinc-100 dark:border-zinc-800 max-h-[200px]"
          onWheel={(e) => e.stopPropagation()}
        >
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-xs text-zinc-500">No models found</p>
          ) : (
            Object.entries(grouped).map(([vendor, vendorModels]) => (
              <div key={vendor}>
                <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {vendor}
                </p>
                {vendorModels.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onChange(m.id)
                      setSearch('')
                      setOpen(false)
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-sm transition-colors',
                      m.id === value
                        ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                    )}
                  >
                    <Check
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        m.id === value ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                    <span className="truncate">{m.name}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

async function readTranscriptFile(file: File): Promise<string> {
  const text = await file.text()
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (ext === 'srt' || ext === 'vtt') {
    return text
      .split('\n')
      .filter((line) => {
        if (/^\d+$/.test(line.trim())) return false
        if (/-->/.test(line)) return false
        if (/^WEBVTT/.test(line.trim())) return false
        if (/^NOTE/.test(line.trim())) return false
        if (/^Kind:/.test(line.trim())) return false
        if (/^Language:/.test(line.trim())) return false
        return true
      })
      .filter((line) => line.trim() !== '')
      .slice(0, 150)
      .join('\n')
  }
  return text
}

export function NewAssessmentDialog({
  open,
  onOpenChange,
  onSubmit,
}: NewAssessmentDialogProps) {
  const { control, handleSubmit, reset, watch, setValue } =
    useForm<AssessmentFormValues>({ defaultValues })

  const { settings } = useSettings()
  const grainEnabled = settings.grain_enabled === 'true'
  const {
    data: models,
    isLoading: modelsLoading,
    error: modelsError,
  } = useModels()

  const source = watch('source')
  const candidateName = watch('candidateName')
  const recordingFile = watch('recordingFile')
  const transcriptMode = watch('transcriptMode')
  const transcriptFile = watch('transcriptFile')
  const transcriptText = watch('transcriptText')
  const selectedGrainRecording = watch('selectedGrainRecording')

  const fileSizeError =
    recordingFile && recordingFile.size > MAX_FILE_SIZE
      ? `File exceeds ${MAX_FILE_SIZE_MB}MB limit`
      : null

  const { data: grainAnalysis, isLoading: analysisLoading } = useGrainAnalysis(
    selectedGrainRecording?.id ?? null,
  )

  const canSubmitUpload =
    candidateName.trim() &&
    recordingFile &&
    !fileSizeError &&
    (transcriptFile || transcriptText.trim())

  const canSubmitGrain = candidateName.trim() && selectedGrainRecording

  const canSubmit = source === 'upload' ? canSubmitUpload : canSubmitGrain

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      reset()
    }
    onOpenChange(nextOpen)
  }

  function handleGrainSelect(recording: GrainRecording) {
    setValue('selectedGrainRecording', recording)
    if (recording.participants.length > 0) {
      setValue('candidateName', recording.participants[0].name)
    } else {
      setValue('candidateName', '')
    }
  }

  async function onFormSubmit(values: AssessmentFormValues) {
    let submitData: SubmitData | undefined

    if (values.source === 'grain' && values.selectedGrainRecording) {
      submitData = {
        sourceType: 'grain',
        candidateName: values.candidateName.trim(),
        model: values.model,
        pipeline: values.pipeline,
        grainRecordingId: values.selectedGrainRecording.id,
      }
    } else if (values.source === 'upload' && values.recordingFile) {
      let transcript = values.transcriptText
      if (values.transcriptMode === 'file' && values.transcriptFile) {
        transcript = await readTranscriptFile(values.transcriptFile)
      }
      submitData = {
        sourceType: 'upload',
        candidateName: values.candidateName.trim(),
        model: values.model,
        pipeline: values.pipeline,
        recording: values.recordingFile,
        transcript,
      }
    }

    if (!submitData) return

    handleOpenChange(false)
    void onSubmit?.(submitData)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
        <form
          onSubmit={handleSubmit(onFormSubmit)}
          className="flex flex-col gap-4 min-h-0 flex-1"
        >
          <DialogHeader>
            <DialogTitle>New Assessment</DialogTitle>
            <DialogDescription>
              Upload an interview recording and transcript to generate a CEFR
              assessment.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 px-4 -mx-4 overflow-y-auto min-h-0 flex-1">
            {/* Source toggle — only show if Grain is enabled */}
            {grainEnabled && (
              <Controller
                control={control}
                name="source"
                render={({ field }) => (
                  <div className="flex rounded-md border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => field.onChange('upload')}
                      className={cn(
                        'flex-1 px-3 py-1.5 text-xs font-medium transition-colors',
                        field.value === 'upload'
                          ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                          : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                      )}
                    >
                      Upload
                    </button>
                    <button
                      type="button"
                      onClick={() => field.onChange('grain')}
                      className={cn(
                        'flex-1 px-3 py-1.5 text-xs font-medium transition-colors border-l border-zinc-200 dark:border-zinc-700',
                        field.value === 'grain'
                          ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                          : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                      )}
                    >
                      Grain
                    </button>
                  </div>
                )}
              />
            )}

            {source === 'upload' ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="candidate-name">Candidate Name</Label>
                  <Controller
                    control={control}
                    name="candidateName"
                    render={({ field }) => (
                      <Input
                        id="candidate-name"
                        placeholder="Enter candidate name..."
                        value={field.value}
                        onChange={field.onChange}
                      />
                    )}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Recording</Label>
                  <Controller
                    control={control}
                    name="recordingFile"
                    render={({ field }) => (
                      <label
                        className={cn(
                          'flex flex-col items-center justify-center w-full h-24 rounded-lg border-2 border-dashed cursor-pointer transition-colors',
                          field.value
                            ? 'border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950'
                            : 'border-zinc-200 dark:border-zinc-700 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950',
                        )}
                      >
                        {field.value ? (
                          <div className="flex items-center gap-2 text-sm text-teal-700 dark:text-teal-300">
                            <Upload className="w-4 h-4" strokeWidth={1.5} />
                            <span className="truncate max-w-[250px]">
                              {field.value.name}
                            </span>
                          </div>
                        ) : (
                          <>
                            <Upload
                              className="w-5 h-5 text-zinc-400 mb-1"
                              strokeWidth={1.5}
                            />
                            <span className="text-xs text-zinc-500 dark:text-zinc-400">
                              Drop audio or video file, or click to browse
                            </span>
                          </>
                        )}
                        <input
                          type="file"
                          className="hidden"
                          accept="audio/*,video/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null
                            field.onChange(file)
                          }}
                        />
                      </label>
                    )}
                  />
                  {fileSizeError && (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                      {fileSizeError}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label>Transcript</Label>
                    <Controller
                      control={control}
                      name="transcriptMode"
                      render={({ field }) => (
                        <div className="flex rounded-md border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => field.onChange('file')}
                            className={cn(
                              'px-2.5 py-1 text-xs font-medium transition-colors',
                              field.value === 'file'
                                ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                                : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                            )}
                          >
                            File
                          </button>
                          <button
                            type="button"
                            onClick={() => field.onChange('paste')}
                            className={cn(
                              'px-2.5 py-1 text-xs font-medium transition-colors border-l border-zinc-200 dark:border-zinc-700',
                              field.value === 'paste'
                                ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                                : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                            )}
                          >
                            Paste
                          </button>
                        </div>
                      )}
                    />
                  </div>
                  {transcriptMode === 'file' ? (
                    <Controller
                      control={control}
                      name="transcriptFile"
                      render={({ field }) => (
                        <label
                          className={cn(
                            'flex items-center justify-center w-full h-12 rounded-lg border-2 border-dashed cursor-pointer transition-colors',
                            field.value
                              ? 'border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950'
                              : 'border-zinc-200 dark:border-zinc-700 hover:border-indigo-300 dark:hover:border-indigo-700',
                          )}
                        >
                          {field.value ? (
                            <span className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-300">
                              <FileText
                                className="w-3.5 h-3.5"
                                strokeWidth={1.5}
                              />
                              {field.value.name}
                            </span>
                          ) : (
                            <span className="text-xs text-zinc-500 dark:text-zinc-400">
                              Upload transcript file (.txt, .srt, .vtt)
                            </span>
                          )}
                          <input
                            type="file"
                            className="hidden"
                            accept=".txt,.srt,.vtt"
                            onChange={(e) =>
                              field.onChange(e.target.files?.[0] ?? null)
                            }
                          />
                        </label>
                      )}
                    />
                  ) : (
                    <Controller
                      control={control}
                      name="transcriptText"
                      render={({ field }) => (
                        <textarea
                          value={field.value}
                          onChange={field.onChange}
                          placeholder="Paste the interview transcript here..."
                          rows={4}
                          className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950 resize-none"
                        />
                      )}
                    />
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label>Grain Recording</Label>
                <Controller
                  control={control}
                  name="selectedGrainRecording"
                  render={() => (
                    <GrainRecordingPicker
                      selectedId={selectedGrainRecording?.id ?? null}
                      onSelect={handleGrainSelect}
                      enabled={open}
                      analysis={grainAnalysis ?? null}
                      analysisLoading={analysisLoading}
                    />
                  )}
                />
              </div>
            )}

            {source === 'grain' && selectedGrainRecording && (
              <div className="space-y-1.5">
                <Label htmlFor="candidate-name">Candidate Name</Label>
                <Controller
                  control={control}
                  name="candidateName"
                  render={({ field }) => (
                    <ParticipantPicker
                      participants={selectedGrainRecording.participants}
                      value={field.value}
                      onChange={field.onChange}
                      analysis={grainAnalysis}
                    />
                  )}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="model">Model</Label>
              {modelsLoading ? (
                <p className="text-xs text-zinc-500">Loading models...</p>
              ) : modelsError ? (
                <p className="text-xs text-red-600 dark:text-red-400">
                  Failed to load models
                </p>
              ) : (
                <Controller
                  control={control}
                  name="model"
                  render={({ field }) => (
                    <ModelPicker
                      models={models ?? []}
                      value={field.value}
                      onChange={field.onChange}
                    />
                  )}
                />
              )}
            </div>

            {/* Pipeline selector */}
            <Controller
              control={control}
              name="pipeline"
              render={({ field }) => (
                <div className="space-y-2">
                  <Label>Scoring pipeline</Label>
                  <div className="flex rounded-md border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                    {(
                      [
                        { value: 'dual', label: 'Dual-call' },
                        { value: 'single', label: 'Single-call' },
                      ] as const
                    ).map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => field.onChange(value)}
                        className={cn(
                          'flex-1 px-3 py-1.5 text-xs font-medium transition-colors',
                          value !== 'dual' &&
                            'border-l border-zinc-200 dark:border-zinc-700',
                          field.value === value
                            ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                            : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                        )}
                      >
                        {label}
                        {value === 'dual' && (
                          <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-teal-600 dark:text-teal-400">
                            recommended
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {field.value === 'dual' ? (
                    <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900 px-3 py-2.5 space-y-1.5">
                      <p className="text-xs font-medium text-indigo-800 dark:text-indigo-300">
                        Two parallel LLM calls — better audio accuracy
                      </p>
                      <ul className="text-xs text-indigo-700 dark:text-indigo-400 space-y-0.5">
                        <li>
                          <span className="font-medium">
                            Call 1 — delivery (audio only):
                          </span>{' '}
                          pronunciation, fluency, accent, interaction. No
                          transcript is sent, so the model must listen to the
                          recording.
                        </li>
                        <li>
                          <span className="font-medium">
                            Call 2 — content (transcript only):
                          </span>{' '}
                          vocabulary, grammar, coherence, pragmatics, task
                          achievement.
                        </li>
                      </ul>
                      <p className="text-[11px] text-indigo-500 dark:text-indigo-500">
                        ~2× API cost · eliminates transcript-anchoring bias on
                        delivery dimensions
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-3 py-2.5 space-y-1">
                      <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        One LLM call — faster and cheaper
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Audio and transcript are sent together. The model scores
                        all 9 dimensions in a single response, but may anchor on
                        the transcript text when scoring pronunciation and
                        fluency instead of listening to the audio.
                      </p>
                      <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                        ~1× API cost · recommended only for quick checks
                      </p>
                    </div>
                  )}
                </div>
              )}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              Run Assessment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
