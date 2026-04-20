/**
 * Custom promptfoo provider — mirrors the production callLLM() flow:
 * reads a local audio/video fixture, extracts MP3 via ffmpeg if needed,
 * and sends audio bytes + transcript to the model via OpenRouter.
 *
 * Used by promptfooconfig.yaml for multi-model comparison.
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
const PROMPT_FILE = resolve(__dirname, '../src/server/services/system-prompt.txt')

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi'])

async function extractAudio(filePath) {
  const ext = extname(filePath).toLowerCase()
  if (!VIDEO_EXTENSIONS.has(ext)) {
    return new Uint8Array(await readFile(filePath))
  }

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

function buildSystemPrompt(candidateName) {
  const nameClause = candidateName
    ? `The candidate's name is "${candidateName}". `
    : ''
  return readFileSync(
    PROMPT_FILE,
    'utf8',
  ).replace('{{nameClause}}', nameClause)
}

export default {
  id: 'openrouter-audio',

  /**
   * Called by promptfoo for each test case.
   * context.vars: { audioFile, transcript, candidateName, modelId }
   * context.options.provider.config.modelId: the OpenRouter model ID
   */
  async callApi(prompt, context) {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set')

    const { audioFile, transcript, candidateName } = context.vars
    const modelId = context.options?.provider?.config?.modelId

    if (!modelId) throw new Error('provider config.modelId is required')
    if (!audioFile) throw new Error('vars.audioFile is required')
    if (!transcript) throw new Error('vars.transcript is required')

    const audioFilePath = resolve(FIXTURES_DIR, audioFile)
    const transcriptText =
      typeof transcript === 'string' && transcript.startsWith('file://')
        ? readFileSync(
            resolve(FIXTURES_DIR, transcript.replace('file://', '')),
            'utf8',
          )
        : transcript

    const audioBytes = await extractAudio(audioFilePath)
    const openrouter = createOpenRouter({ apiKey })
    const systemPrompt = buildSystemPrompt(candidateName ?? 'Candidate')

    const { text } = await generateText({
      model: openrouter(modelId),
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
            { type: 'text', text: `Transcript:\n${transcriptText}` },
          ],
        },
      ],
    })

    return { output: text }
  },
}
