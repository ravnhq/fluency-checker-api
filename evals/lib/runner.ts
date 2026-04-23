/**
 * Eval runner — mirrors the production callLLM() pipeline:
 *   1. Read a local audio/video file from evals/fixtures/
 *   2. If video: run ffmpeg to extract mono 16 kHz MP3 (same flags as production)
 *   3. Send audio bytes + transcript to the model via the Vercel AI SDK
 *
 * Supports two orthogonal dimensions for A/B testing:
 *
 *   transcriptMode: 'raw' | 'framed'
 *     'raw'    — old baseline: "Transcript:\n..."
 *     'framed' — fix #1: ASR disclaimer + audio-trust instruction (Gadhia et al. 2025)
 *
 *   pipeline: 'single' | 'dual'
 *     'single' — one LLM call: audio + transcript → all 9 dimensions
 *     'dual'   — two parallel calls:
 *                  call 1 (delivery): audio only  → pronunciation, fluency, accent, interaction
 *                  call 2 (content):  transcript  → vocabulary, grammar, coherence, pragmatics, taskAchievement
 *
 * Completely isolated from server infrastructure — no DB, no R2, no SSE.
 * Only requires OPENROUTER_API_KEY and ffmpeg (bundled via ffmpeg-static).
 */
import { generateObject } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import ffmpegStatic from 'ffmpeg-static'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  buildSystemPrompt,
  buildDeliveryPrompt,
  buildContentPrompt,
} from '../../src/server/services/prompt.js'
import {
  singleAssessmentSchema,
  deliverySchema,
  contentSchema,
} from '../../src/server/services/assessment-schema.js'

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

/**
 * Controls how the transcript is framed in the user message (single-call pipeline).
 * 'raw'    — baseline: "Transcript:\n..."
 * 'framed' — fix #1: ASR disclaimer + audio-trust instruction
 */
export type TranscriptMode = 'raw' | 'framed'

/**
 * Controls which LLM pipeline is used.
 * 'single' — one call: audio + transcript → all 9 dimensions
 * 'dual'   — two parallel calls: delivery (audio only) + content (transcript only)
 */
export type Pipeline = 'single' | 'dual'

// ── Audio extraction ──────────────────────────────────────────────────────────

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi'])

export async function extractAudio(filePath: string): Promise<Uint8Array> {
  const ext = extname(filePath).toLowerCase()

  if (!VIDEO_EXTENSIONS.has(ext)) {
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

// ── Transcript framing ────────────────────────────────────────────────────────

/**
 * Build the transcript user-message text based on the chosen mode.
 * Only used in the single-call pipeline; dual-call sends no transcript to the delivery call.
 */
export function buildTranscriptText(
  transcript: string,
  mode: TranscriptMode,
): string {
  if (mode === 'framed') {
    return (
      `Auto-generated transcript (ASR output — may contain errors. ` +
      `For pronunciation, fluency, and accent dimensions: trust the audio recording, not this text):\n` +
      transcript
    )
  }
  return `Transcript:\n${transcript}`
}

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
  model: string
  audioFile: string
  transcript: string
  candidateName?: string
  /**
   * How to frame the transcript in the single-call pipeline.
   * Defaults to 'framed' (matches current production after fix #1).
   * Pass 'raw' to test the old baseline.
   */
  transcriptMode?: TranscriptMode
  /**
   * Which LLM pipeline to use.
   * Defaults to 'single'. Pass 'dual' to test the two-call split.
   */
  pipeline?: Pipeline
}

// ── Single-call pipeline ──────────────────────────────────────────────────────

async function runSingle(
  or: ReturnType<typeof createOpenRouter>,
  opts: Required<RunEvalOpts>,
  audioBytes: Uint8Array,
): Promise<AssessmentResult> {
  const { object } = await generateObject({
    model: or(opts.model),
    schema: singleAssessmentSchema,
    messages: [
      { role: 'system', content: buildSystemPrompt(opts.candidateName) },
      {
        role: 'user',
        content: [
          { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
          {
            type: 'text',
            text: buildTranscriptText(opts.transcript, opts.transcriptMode),
          },
        ],
      },
    ],
  })
  return object as AssessmentResult
}

// ── Dual-call pipeline ────────────────────────────────────────────────────────

async function runDual(
  or: ReturnType<typeof createOpenRouter>,
  opts: Required<RunEvalOpts>,
  audioBytes: Uint8Array,
): Promise<AssessmentResult> {
  const [deliveryRes, contentRes] = await Promise.all([
    // Call 1: delivery — audio only, no transcript
    generateObject({
      model: or(opts.model),
      schema: deliverySchema,
      messages: [
        { role: 'system', content: buildDeliveryPrompt(opts.candidateName) },
        {
          role: 'user',
          content: [
            { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
          ],
        },
      ],
    }),
    // Call 2: content — transcript only
    generateObject({
      model: or(opts.model),
      schema: contentSchema,
      messages: [
        { role: 'system', content: buildContentPrompt(opts.candidateName) },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Auto-generated transcript (ASR output — may contain errors):\n${opts.transcript}`,
            },
          ],
        },
      ],
    }),
  ])

  const scores = { ...deliveryRes.object.scores, ...contentRes.object.scores }
  const overallLevel = computeOverallLevel(scores)
  const summary = [
    deliveryRes.object.deliverySummary,
    contentRes.object.contentSummary,
  ]
    .filter(Boolean)
    .join(' ')

  return { overallLevel, scores, summary } as AssessmentResult
}

// ── Public entry point ────────────────────────────────────────────────────────

export async function runEval(
  opts: RunEvalOpts,
): Promise<{ result: AssessmentResult; audioBytes: number }> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set')

  const resolved: Required<RunEvalOpts> = {
    transcriptMode: 'framed',
    pipeline: 'single',
    candidateName: 'Candidate',
    ...opts,
  }

  const audio = await extractAudio(resolved.audioFile)
  const or = createOpenRouter({ apiKey })

  const result =
    resolved.pipeline === 'dual'
      ? await runDual(or, resolved, audio)
      : await runSingle(or, resolved, audio)

  return { result, audioBytes: audio.byteLength }
}
