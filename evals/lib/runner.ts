/**
 * Eval runner — mirrors the production callLLM() pipeline:
 *   1. Read a local audio/video file from evals/fixtures/
 *   2. If video: run ffmpeg to extract mono 16 kHz MP3 (same flags as production)
 *   3. Send audio bytes + transcript to the model via the Vercel AI SDK
 *
 * Completely isolated from server infrastructure — no DB, no R2, no SSE.
 * Only requires OPENROUTER_API_KEY and ffmpeg (bundled via ffmpeg-static).
 */
import { generateText } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import ffmpegStatic from 'ffmpeg-static'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { buildSystemPrompt } from '../../src/server/services/prompt.js'

// ── Types ─────────────────────────────────────────────────────────────────────

const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type CefrLevel = (typeof CEFR_ORDER)[number]

export interface DimensionScore {
  level: CefrLevel
  score: number
  summary: string
}

export interface AssessmentResult {
  overallLevel: CefrLevel
  scores: {
    vocabulary: DimensionScore
    grammar: DimensionScore
    fluency: DimensionScore
    coherence: DimensionScore
    pronunciation: DimensionScore
    accent: DimensionScore
    interaction?: DimensionScore
    pragmatics?: DimensionScore
    taskAchievement?: DimensionScore
  }
  summary: string
}

/** Score ranges that must be respected per CEFR level. */
export const SCORE_RANGES: Record<CefrLevel, [number, number]> = {
  A1: [5, 19],
  A2: [20, 39],
  B1: [40, 59],
  B2: [60, 74],
  C1: [75, 89],
  C2: [90, 100],
}

// ── Audio extraction ──────────────────────────────────────────────────────────

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi'])

/**
 * Given a local file path, return MP3 audio bytes.
 * Videos are converted with ffmpeg (mono, 16 kHz) — same flags as production.
 * Audio files are read directly.
 */
export async function extractAudio(filePath: string): Promise<Uint8Array> {
  const ext = extname(filePath).toLowerCase()

  if (!VIDEO_EXTENSIONS.has(ext)) {
    // Already audio — read directly
    return new Uint8Array(await readFile(filePath))
  }

  const uuid = randomUUID()
  const outputPath = join(tmpdir(), `eval-${uuid}.mp3`)

  try {
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(ffmpegStatic!, [
        '-i',
        filePath,
        '-vn',
        '-acodec',
        'libmp3lame',
        '-ar',
        '16000',
        '-ac',
        '1',
        '-y',
        outputPath,
      ])

      const stderrLines: string[] = []
      createInterface({ input: proc.stderr }).on('line', (l) => {
        if (l.trim()) stderrLines.push(l)
      })

      proc.on('close', (code) => {
        if (code === 0) resolve()
        else
          reject(
            new Error(
              `ffmpeg exited ${code}\n${stderrLines.slice(-5).join('\n')}`,
            ),
          )
      })
      proc.on('error', reject)
    })

    return new Uint8Array(await readFile(outputPath))
  } finally {
    await unlink(outputPath).catch(() => undefined)
  }
}

// ── JSON helpers ──────────────────────────────────────────────────────────────

/** Strip markdown fences and extract JSON from an LLM response. */
export function extractJSON(text: string): unknown {
  const tagMatch = text.match(/<assessment>([\s\S]*?)<\/assessment>/)
  const raw = tagMatch ? tagMatch[1].trim() : text.trim()
  const fenceMatch = raw.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/m)
  const jsonStr = fenceMatch ? fenceMatch[1].trim() : raw
  // In evals, a parse failure is meaningful signal — no repair fallback.
  return JSON.parse(jsonStr)
}

/** Compute overall CEFR level as the median of dimension levels (conservative). */
export function computeOverallLevel(
  scores: Record<string, { level: string } | undefined>,
): CefrLevel {
  const levels = Object.values(scores)
    .filter(
      (s): s is { level: string } => s != null && typeof s.level === 'string',
    )
    .map((s) => CEFR_ORDER.indexOf(s.level as CefrLevel))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b)

  if (levels.length === 0) return 'B1'
  const mid = Math.floor(levels.length / 2)
  const medianIdx =
    levels.length % 2 === 1
      ? levels[mid]
      : Math.min(levels[mid - 1], levels[mid])
  return CEFR_ORDER[medianIdx]
}

// ── Runner ────────────────────────────────────────────────────────────────────

export interface RunEvalOpts {
  /** OpenRouter model ID, e.g. 'google/gemini-2.0-flash-001' */
  model: string
  /**
   * Absolute path to an audio or video fixture file.
   * Video files are converted to MP3 via ffmpeg before sending.
   */
  audioFile: string
  /** Interview transcript (text). Sent alongside audio, same as production. */
  transcript: string
  candidateName?: string
}

/**
 * Run a single eval against one model.
 * Mirrors the production callLLM() — sends audio bytes + transcript together.
 */
export async function runEval(
  opts: RunEvalOpts,
): Promise<{ result: AssessmentResult; raw: string; audioBytes: number }> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set')

  const audioBytes = await extractAudio(opts.audioFile)
  const openrouter = createOpenRouter({ apiKey })
  const systemPrompt = buildSystemPrompt(opts.candidateName ?? 'Candidate')

  const { text } = await generateText({
    model: openrouter(opts.model),
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: [
          { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
          { type: 'text', text: `Transcript:\n${opts.transcript}` },
        ],
      },
    ],
  })

  const parsed = extractJSON(text) as AssessmentResult
  return { result: parsed, raw: text, audioBytes: audioBytes.byteLength }
}
