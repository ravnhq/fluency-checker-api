/**
 * Custom promptfoo provider — mirrors the production pipeline.
 *
 * Supports two orthogonal vars:
 *
 *   transcriptMode: 'raw' | 'framed'
 *     Controls how the transcript is framed in the single-call pipeline.
 *     Defaults to 'framed'.
 *
 *   pipeline: 'single' | 'dual'
 *     'single' — one LLM call: audio + transcript → all 9 dimensions
 *     'dual'   — two parallel calls:
 *                  delivery: audio only  → pronunciation, fluency, accent, interaction
 *                  content:  transcript  → vocabulary, grammar, coherence, pragmatics, taskAchievement
 *     Defaults to 'single'.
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
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURES_DIR = resolve(__dirname, 'fixtures')
const PROMPT_DIR = resolve(__dirname, '../src/server/services')

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi'])

// ── Audio ─────────────────────────────────────────────────────────────────────

async function extractAudio(filePath) {
  const ext = extname(filePath).toLowerCase()
  if (!VIDEO_EXTENSIONS.has(ext))
    return new Uint8Array(await readFile(filePath))

  const outputPath = join(tmpdir(), `eval-${randomUUID()}.mp3`)
  try {
    await new Promise((resolve, reject) => {
      const proc = spawn(ffmpegStatic, [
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
      const lines = []
      createInterface({ input: proc.stderr }).on('line', (l) => {
        if (l.trim()) lines.push(l)
      })
      proc.on('close', (code) => {
        if (code === 0) resolve()
        else reject(new Error(`ffmpeg ${code}\n${lines.slice(-5).join('\n')}`))
      })
      proc.on('error', reject)
    })
    return new Uint8Array(await readFile(outputPath))
  } finally {
    await unlink(outputPath).catch(() => undefined)
  }
}

// ── Prompts ───────────────────────────────────────────────────────────────────

function loadPrompt(filename, candidateName) {
  const nameClause = candidateName
    ? `The candidate's name is "${candidateName}". `
    : ''
  return readFileSync(resolve(PROMPT_DIR, filename), 'utf8').replace(
    '{{nameClause}}',
    nameClause,
  )
}

function buildSinglePrompt(candidateName) {
  return loadPrompt('system-prompt.txt', candidateName)
}
function buildDeliveryPrompt(candidateName) {
  return loadPrompt('system-prompt-delivery.txt', candidateName)
}
function buildContentPrompt(candidateName) {
  return loadPrompt('system-prompt-content.txt', candidateName)
}

// ── Transcript framing ────────────────────────────────────────────────────────

function buildTranscriptText(transcript, mode) {
  return mode === 'framed'
    ? `Auto-generated transcript (ASR output — may contain errors. For pronunciation, fluency, and accent dimensions: trust the audio recording, not this text):\n${transcript}`
    : `Transcript:\n${transcript}`
}

// ── JSON merge helper ─────────────────────────────────────────────────────────

function extractJSON(text) {
  const fenceMatch = text.trim().match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/m)
  const raw = fenceMatch ? fenceMatch[1].trim() : text.trim()
  return JSON.parse(raw)
}

// ── Provider ──────────────────────────────────────────────────────────────────

export default {
  id: 'openrouter-audio',

  async callApi(prompt, context) {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set')

    const {
      audioFile,
      transcript,
      candidateName,
      transcriptMode = 'framed',
      pipeline = 'single',
    } = context.vars

    const modelId = context.options?.provider?.config?.modelId
    if (!modelId) throw new Error('provider config.modelId is required')
    if (!audioFile) throw new Error('vars.audioFile is required')
    if (!transcript) throw new Error('vars.transcript is required')

    const transcriptText =
      typeof transcript === 'string' && transcript.startsWith('file://')
        ? readFileSync(
            resolve(FIXTURES_DIR, transcript.replace('file://', '')),
            'utf8',
          )
        : transcript

    const audioBytes = await extractAudio(resolve(FIXTURES_DIR, audioFile))
    const openrouter = createOpenRouter({ apiKey })
    const model = openrouter(modelId)
    const name = candidateName ?? 'Candidate'

    // ── Single-call pipeline ──────────────────────────────────────────────────
    if (pipeline === 'single') {
      const { text } = await generateText({
        model,
        messages: [
          { role: 'system', content: buildSinglePrompt(name) },
          {
            role: 'user',
            content: [
              { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
              {
                type: 'text',
                text: buildTranscriptText(transcriptText, transcriptMode),
              },
            ],
          },
        ],
      })
      return { output: text }
    }

    // ── Dual-call pipeline ────────────────────────────────────────────────────
    const [deliveryRes, contentRes] = await Promise.all([
      // Call 1: delivery — audio only, no transcript
      generateText({
        model,
        messages: [
          { role: 'system', content: buildDeliveryPrompt(name) },
          {
            role: 'user',
            content: [
              { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
            ],
          },
        ],
      }),
      // Call 2: content — transcript only
      generateText({
        model,
        messages: [
          { role: 'system', content: buildContentPrompt(name) },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Auto-generated transcript (ASR output — may contain errors):\n${transcriptText}`,
              },
            ],
          },
        ],
      }),
    ])

    const delivery = extractJSON(deliveryRes.text)
    const content = extractJSON(contentRes.text)

    const merged = {
      scores: { ...delivery.scores, ...content.scores },
      summary: [delivery.deliverySummary, content.contentSummary]
        .filter(Boolean)
        .join(' '),
    }

    return { output: JSON.stringify(merged) }
  },
}
