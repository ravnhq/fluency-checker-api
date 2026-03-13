import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import {
  Upload,
  X,
  FileAudio,
  FileVideo,
  FileText,
  Loader2,
  RotateCcw,
  Check,
  Bug,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { AssessmentResult } from '@/components/AssessmentResult'
import { ModelSelector } from '@/components/ModelSelector'
import { useModelConfig } from '@/hooks/useModelConfig'

export const Route = createFileRoute('/')({ component: App })

type AssessmentResponse = {
  transcript: string
  assessment: string
  provider: string
  model: string
  candidateName: string
}

type StageStatus = 'pending' | 'active' | 'done'
type StageItem = { id: string; label: string; status: StageStatus }

const TRANSCRIPT_MAX_LINES = 150

function parseCaptionFile(raw: string): string {
  const lines = raw.split('\n')
  const text: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/^WEBVTT/.test(trimmed)) continue
    if (/^\d+$/.test(trimmed)) continue
    if (/-->/.test(trimmed)) continue
    if (/^(NOTE|STYLE|REGION)\b/.test(trimmed)) continue
    text.push(trimmed)
  }
  return text.join('\n')
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function buildStages(_provider: string, isVideo: boolean): StageItem[] {
  const items: StageItem[] = []
  if (isVideo) items.push({ id: 'extracting_audio', label: 'Extracting audio', status: 'pending' })
  items.push({ id: 'assessing', label: 'Assessing English', status: 'pending' })
  return items
}

/** Color a debug log line based on its content */
function logLineClass(line: string): string {
  if (line.includes('ERROR')) return 'text-red-400'
  if (line.includes('[ffmpeg]')) return 'text-emerald-400'
  if (/\d+ms/.test(line)) return 'text-yellow-400'
  if (line.includes('START')) return 'text-white font-semibold'
  if (line.includes('done') || line.includes('responded')) return 'text-sky-400'
  return 'text-zinc-400'
}

function App() {
  const modelConfig = useModelConfig()
  const [candidateName, setCandidateName] = useState('')
  const [mediaFile, setMediaFile] = useState<File | null>(null)
  const [transcript, setTranscript] = useState('')
  const [stages, setStages] = useState<StageItem[]>([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [result, setResult] = useState<AssessmentResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [debugMode, setDebugMode] = useState(false)
  const [debugLog, setDebugLog] = useState<string[]>([])

  const fileInputRef = useRef<HTMLInputElement>(null)
  const transcriptFileRef = useRef<HTMLInputElement>(null)
  const debugLogRef = useRef<HTMLDivElement>(null)

  const isVideo = mediaFile?.type.startsWith('video/') ?? false

  useEffect(() => {
    if (debugLogRef.current) {
      debugLogRef.current.scrollTop = debugLogRef.current.scrollHeight
    }
  }, [debugLog])

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setMediaFile(file)
    setResult(null)
    setError(null)
    setStages([])
    setDebugLog([])
  }

  function clearFile() {
    setMediaFile(null)
    setResult(null)
    setError(null)
    setStages([])
    setDebugLog([])
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  async function handleTranscriptFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const raw = await file.text()
    const text =
      file.name.endsWith('.srt') || file.name.endsWith('.vtt') ? parseCaptionFile(raw) : raw
    setTranscript(text.split('\n').slice(0, TRANSCRIPT_MAX_LINES).join('\n'))
    if (transcriptFileRef.current) transcriptFileRef.current.value = ''
  }

  function handleTranscriptChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const lines = e.target.value.split('\n')
    setTranscript(
      lines.length > TRANSCRIPT_MAX_LINES
        ? lines.slice(0, TRANSCRIPT_MAX_LINES).join('\n')
        : e.target.value,
    )
  }

  function handleReset() {
    clearFile()
    setTranscript('')
    setCandidateName('')
    setStages([])
    setResult(null)
    setError(null)
    setDebugLog([])
  }

  async function handleAssess() {
    if (!mediaFile || !transcript.trim()) return

    const initialStages = buildStages(modelConfig.config.provider, isVideo)
    const startStages = initialStages.map((s, i) =>
      i === 0 ? { ...s, status: 'active' as StageStatus } : s,
    )
    setStages(startStages)
    setIsProcessing(true)
    setError(null)
    setResult(null)
    setDebugLog([])

    const form = new FormData()
    form.append('file', mediaFile, mediaFile.name)
    form.append('transcript', transcript)
    form.append('provider', modelConfig.config.provider)
    form.append('model', modelConfig.config.model)
    form.append('candidateName', candidateName.trim())
    form.append('debug', String(debugMode))

    try {
      const res = await fetch('/api/assess', { method: 'POST', body: form })
      if (!res.ok) {
        const err = (await res.json()) as { error?: string }
        throw new Error(err.error ?? 'Assessment failed')
      }

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let currentStages = startStages

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const payload = JSON.parse(line.slice(6)) as {
            stage?: string
            message?: string
            result?: AssessmentResponse
            error?: string
          }

          if (payload.error) throw new Error(payload.error)

          if (payload.stage === 'debug' && payload.message) {
            setDebugLog((prev) => [...prev, payload.message!])
          } else if (payload.stage === 'done' && payload.result) {
            currentStages = currentStages.map((s) => ({ ...s, status: 'done' as StageStatus }))
            setStages([...currentStages])
            setResult(payload.result)
          } else if (payload.stage) {
            currentStages = currentStages.map((s) => {
              if (s.id === payload.stage) return { ...s, status: 'active' }
              if (s.status === 'active') return { ...s, status: 'done' }
              return s
            })
            setStages([...currentStages])
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
    } finally {
      setIsProcessing(false)
    }
  }

  const fileUrl = mediaFile ? URL.createObjectURL(mediaFile) : null
  const lineCount = transcript ? transcript.split('\n').length : 0

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      {/* Header */}
      <div className="mb-8">
        <div className="mb-4 text-center">
          <h1 className="text-3xl font-bold tracking-tight">English Level Assessment</h1>
          <p className="mt-2 text-muted-foreground">
            Upload a call recording and paste the transcript to assess the candidate's English
            proficiency against the CEFR framework.
          </p>
        </div>
        <div className="flex flex-wrap items-end justify-center gap-3">
          <ModelSelector {...modelConfig} />
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-transparent select-none" aria-hidden>·</span>
            <button
              type="button"
              onClick={() => setDebugMode((v) => !v)}
              title="Toggle debug mode"
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-[7px] text-xs transition-colors ${
                debugMode
                  ? 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400'
                  : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Bug className="h-3.5 w-3.5" />
              {debugMode ? 'Debug: ON' : 'Debug'}
            </button>
          </div>
        </div>
      </div>

      {/* Candidate Name */}
      <Card className="mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium text-muted-foreground">
            Candidate Name
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Input
            placeholder="e.g. John Doe"
            value={candidateName}
            onChange={(e) => setCandidateName(e.target.value)}
          />
        </CardContent>
      </Card>

      {/* Call Recording */}
      <Card className="mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium text-muted-foreground">
            Call Recording
          </CardTitle>
        </CardHeader>
        <CardContent>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*"
            className="hidden"
            onChange={handleFileChange}
          />
          {mediaFile ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between rounded-lg border px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  {isVideo ? (
                    <FileVideo className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <FileAudio className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="text-sm truncate">{mediaFile.name}</span>
                  <Badge variant="secondary" className="shrink-0 text-xs">
                    {formatBytes(mediaFile.size)}
                  </Badge>
                </div>
                <Button variant="ghost" size="icon" onClick={clearFile} className="shrink-0 h-7 w-7">
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
              {fileUrl &&
                (isVideo ? (
                  <video src={fileUrl} controls className="w-full rounded-lg" />
                ) : (
                  <audio src={fileUrl} controls className="w-full" />
                ))}
              {modelConfig.config.provider === 'openai' && (
                <p className="text-xs text-muted-foreground">
                  Audio is used by Google models only. OpenAI uses the transcript below.
                </p>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full flex-col items-center gap-3 rounded-lg border-2 border-dashed p-8 cursor-pointer transition-colors hover:bg-muted/50"
            >
              <Upload className="h-8 w-8 text-muted-foreground" />
              <div className="text-center">
                <p className="text-sm font-medium">Click to upload</p>
                <p className="text-xs text-muted-foreground mt-1">Video or audio file</p>
              </div>
            </button>
          )}
        </CardContent>
      </Card>

      {/* Call Transcript */}
      <Card className="mb-6">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base font-medium text-muted-foreground">
              Call Transcript
            </CardTitle>
            <button
              type="button"
              onClick={() => transcriptFileRef.current?.click()}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <FileText className="h-3.5 w-3.5" />
              Import .txt / .srt / .vtt
            </button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <input
            ref={transcriptFileRef}
            type="file"
            accept=".txt,.srt,.vtt,text/plain"
            className="hidden"
            onChange={handleTranscriptFile}
          />
          <Textarea
            value={transcript}
            onChange={handleTranscriptChange}
            placeholder={`Person A: Hello, thanks for joining...\nPerson B: Thank you for having me...`}
            className="max-h-[240px] resize-none overflow-y-auto font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground text-right">
            {lineCount} / {TRANSCRIPT_MAX_LINES} lines
          </p>
        </CardContent>
      </Card>

      {/* Processing queue */}
      {stages.length > 0 && (
        <div className="mb-6 rounded-xl border bg-card px-5 py-4">
          <p className="mb-4 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Processing
          </p>
          <div className="flex flex-col gap-0">
            {stages.map((stage, i) => (
              <div key={stage.id} className="flex gap-4">
                {/* Icon + connecting line */}
                <div className="flex flex-col items-center">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-all ${
                      stage.status === 'done'
                        ? 'border-emerald-500 bg-emerald-500'
                        : stage.status === 'active'
                          ? 'border-primary bg-primary/10'
                          : 'border-muted-foreground/25 bg-muted/40'
                    }`}
                  >
                    {stage.status === 'done' && <Check className="h-3.5 w-3.5 text-white" />}
                    {stage.status === 'active' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    )}
                    {stage.status === 'pending' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/30" />
                    )}
                  </div>
                  {i < stages.length - 1 && (
                    <div
                      className={`mt-0.5 w-0.5 flex-1 min-h-[20px] rounded-full transition-all ${
                        stage.status === 'done' ? 'bg-emerald-400/60' : 'bg-muted-foreground/15'
                      }`}
                    />
                  )}
                </div>
                {/* Label */}
                <div className={`pb-4 pt-0.5 text-sm ${i < stages.length - 1 ? '' : ''}`}>
                  <span
                    className={
                      stage.status === 'done'
                        ? 'text-muted-foreground line-through decoration-emerald-400/70'
                        : stage.status === 'active'
                          ? 'font-medium text-foreground'
                          : 'text-muted-foreground/50'
                    }
                  >
                    {stage.label}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Submit */}
      {!result && (
        <Button
          size="lg"
          className="w-full gap-2"
          disabled={!mediaFile || !transcript.trim() || isProcessing}
          onClick={handleAssess}
        >
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Processing…
            </>
          ) : (
            "Assess Candidate's English"
          )}
        </Button>
      )}

      {/* Debug terminal */}
      {debugMode && debugLog.length > 0 && (
        <details className="group mt-6 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-xl" open>
          {/* Terminal chrome / summary */}
          <summary className="flex cursor-pointer list-none items-center gap-2 border-b border-zinc-800 bg-zinc-900 px-4 py-2.5 select-none">
            <span className="h-3 w-3 rounded-full bg-red-500/80" />
            <span className="h-3 w-3 rounded-full bg-yellow-500/80" />
            <span className="h-3 w-3 rounded-full bg-green-500/80" />
            <span className="ml-3 flex flex-1 items-center gap-1.5 text-xs text-zinc-500">
              <Bug className="h-3 w-3" />
              debug log
              <span className="ml-1 text-zinc-700">({debugLog.length} lines)</span>
            </span>
            <svg
              className="h-3.5 w-3.5 text-zinc-600 transition-transform group-open:rotate-180"
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </summary>
          {/* Log lines */}
          <div
            ref={debugLogRef}
            className="max-h-[360px] overflow-y-auto px-4 py-3 font-mono text-[11px] leading-5"
          >
            {debugLog.map((line, i) => {
              const tsMatch = line.match(/^\[(\d{2}:\d{2}:\d{2}\.\d{3})\] (.*)$/)
              return (
                <div key={i} className="flex gap-2">
                  {tsMatch ? (
                    <>
                      <span className="shrink-0 select-none text-zinc-600">{tsMatch[1]}</span>
                      <span className={logLineClass(tsMatch[2])}>{tsMatch[2]}</span>
                    </>
                  ) : (
                    <span className={logLineClass(line)}>{line}</span>
                  )}
                </div>
              )
            })}
            {isProcessing && (
              <div className="mt-1 flex items-center gap-1 text-zinc-600">
                <span className="animate-pulse">▋</span>
              </div>
            )}
          </div>
        </details>
      )}

      {/* Error */}
      {error && (
        <Card className="mt-6 border-destructive">
          <CardContent className="pt-6 text-destructive">{error}</CardContent>
        </Card>
      )}

      {/* Result */}
      {result && (
        <div className="mt-6 flex flex-col gap-4">
          <AssessmentResult
            transcript={result.transcript}
            assessment={result.assessment}
            provider={result.provider}
            model={result.model}
            candidateName={result.candidateName}
          />
          <Button variant="outline" className="gap-2" onClick={handleReset}>
            <RotateCcw className="h-4 w-4" />
            Start Over
          </Button>
        </div>
      )}
    </main>
  )
}
