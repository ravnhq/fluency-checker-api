import { useState } from 'react'
import { Upload, FileText, Plus } from 'lucide-react'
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
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { PROVIDERS, type Provider } from '@/lib/model-config'

interface NewAssessmentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit?: (data: {
    candidateName: string
    provider: string
    model: string
    recording: File
    transcript: string
  }) => void
}

const providerEntries = Object.entries(PROVIDERS) as [Provider, (typeof PROVIDERS)[Provider]][]

export function NewAssessmentDialog({
  open,
  onOpenChange,
  onSubmit,
}: NewAssessmentDialogProps) {
  const [candidateName, setCandidateName] = useState('')
  const [provider, setProvider] = useState<Provider>('openai')
  const [model, setModel] = useState(PROVIDERS.openai.models[0].id)
  const [recordingFile, setRecordingFile] = useState<File | null>(null)
  const [transcriptMode, setTranscriptMode] = useState<'file' | 'paste'>('file')
  const [transcriptFile, setTranscriptFile] = useState<File | null>(null)
  const [transcriptText, setTranscriptText] = useState('')

  const canSubmit =
    candidateName.trim() && recordingFile && (transcriptFile || transcriptText.trim())

  function handleProviderChange(newProvider: Provider) {
    setProvider(newProvider)
    setModel(PROVIDERS[newProvider].models[0].id)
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

  async function handleSubmit() {
    if (!canSubmit || !recordingFile) return

    let transcript = transcriptText
    if (transcriptMode === 'file' && transcriptFile) {
      transcript = await readTranscriptFile(transcriptFile)
    }

    onSubmit?.({
      candidateName: candidateName.trim(),
      provider,
      model,
      recording: recordingFile,
      transcript,
    })
    onOpenChange(false)
    // Reset form
    setCandidateName('')
    setRecordingFile(null)
    setTranscriptFile(null)
    setTranscriptText('')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New Assessment</DialogTitle>
          <DialogDescription>
            Upload an interview recording and transcript to generate a CEFR assessment.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="candidate-name">Candidate Name</Label>
            <Input
              id="candidate-name"
              placeholder="Enter candidate name..."
              value={candidateName}
              onChange={(e) => setCandidateName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Recording</Label>
            <label
              className={cn(
                'flex flex-col items-center justify-center w-full h-24 rounded-lg border-2 border-dashed cursor-pointer transition-colors',
                recordingFile
                  ? 'border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950'
                  : 'border-zinc-200 dark:border-zinc-700 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950',
              )}
            >
              {recordingFile ? (
                <div className="flex items-center gap-2 text-sm text-teal-700 dark:text-teal-300">
                  <Upload className="w-4 h-4" strokeWidth={1.5} />
                  <span className="truncate max-w-[250px]">{recordingFile.name}</span>
                </div>
              ) : (
                <>
                  <Upload className="w-5 h-5 text-zinc-400 mb-1" strokeWidth={1.5} />
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Drop audio or video file, or click to browse
                  </span>
                </>
              )}
              <input
                type="file"
                className="hidden"
                accept="audio/*,video/*"
                onChange={(e) => setRecordingFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Transcript</Label>
              <div className="flex rounded-md border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setTranscriptMode('file')}
                  className={cn(
                    'px-2.5 py-1 text-xs font-medium transition-colors',
                    transcriptMode === 'file'
                      ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                      : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                  )}
                >
                  File
                </button>
                <button
                  type="button"
                  onClick={() => setTranscriptMode('paste')}
                  className={cn(
                    'px-2.5 py-1 text-xs font-medium transition-colors border-l border-zinc-200 dark:border-zinc-700',
                    transcriptMode === 'paste'
                      ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                      : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
                  )}
                >
                  Paste
                </button>
              </div>
            </div>
            {transcriptMode === 'file' ? (
              <label
                className={cn(
                  'flex items-center justify-center w-full h-12 rounded-lg border-2 border-dashed cursor-pointer transition-colors',
                  transcriptFile
                    ? 'border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950'
                    : 'border-zinc-200 dark:border-zinc-700 hover:border-indigo-300 dark:hover:border-indigo-700',
                )}
              >
                {transcriptFile ? (
                  <span className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-300">
                    <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {transcriptFile.name}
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
                  onChange={(e) => setTranscriptFile(e.target.files?.[0] ?? null)}
                />
              </label>
            ) : (
              <textarea
                value={transcriptText}
                onChange={(e) => setTranscriptText(e.target.value)}
                placeholder="Paste the interview transcript here..."
                rows={4}
                className="w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950 resize-none"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="provider">Provider</Label>
              <select
                id="provider"
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as Provider)}
                className="h-9 w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950"
              >
                {providerEntries.map(([key, config]) => (
                  <option key={key} value={key}>
                    {config.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="model">Model</Label>
              <select
                id="model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="h-9 w-full rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950"
              >
                {PROVIDERS[provider].models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <Plus className="w-4 h-4" strokeWidth={1.5} />
            Run Assessment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
