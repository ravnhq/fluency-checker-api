import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { streamSSE } from 'hono/streaming'
import { generateText } from 'ai'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'
import ffmpegStatic from 'ffmpeg-static'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Provider } from '../src/lib/model-config'

const app = new Hono()

app.use('/api/*', cors({ origin: 'http://localhost:8081' }))
app.use('/api/*', bodyLimit({ maxSize: 250 * 1024 * 1024 })) // 250MB

const VIDEO_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
  'video/avi',
  'video/x-msvideo',
])

type SSEStream = Parameters<Parameters<typeof streamSSE>[1]>[0]

async function dbg(stream: SSEStream, message: string) {
  const ts = new Date().toISOString().slice(11, 23) // HH:MM:SS.mmm
  console.log(`[debug] ${ts} ${message}`)
  await stream.writeSSE({ data: JSON.stringify({ stage: 'debug', message: `[${ts}] ${message}` }) })
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** Run ffmpeg via spawn, collect all stderr lines, resolve when done */
async function extractAudio(
  inputPath: string,
  outputPath: string,
): Promise<{ durationMs: number; stderr: string[] }> {
  const t0 = Date.now()
  const stderrLines: string[] = []

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegStatic!, [
      '-i', inputPath,
      '-vn',
      '-acodec', 'libmp3lame',
      '-ar', '16000',
      '-ac', '1',
      '-y',
      outputPath,
    ])

    createInterface({ input: proc.stderr! }).on('line', (line) => {
      if (line.trim()) stderrLines.push(line)
    })

    proc.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg exited with code ${code}\n${stderrLines.slice(-5).join('\n')}`))
    })
    proc.on('error', reject)
  })

  return { durationMs: Date.now() - t0, stderr: stderrLines }
}

function buildSystemPrompt(candidateName: string): string {
  const nameClause = candidateName ? `The candidate's name is "${candidateName}". ` : ''
  return `You are an expert English language assessor trained in the CEFR framework (A1–C2).
You are evaluating a candidate in a job interview call. ${nameClause}Analyze only the candidate's (interviewee's) English — not the interviewer's.
Identify who the candidate is from context (they are typically answering questions, not asking them).

Your assessment must include:
1. **Overall CEFR Level** (A1/A2/B1/B2/C1/C2) with a brief justification
2. **Vocabulary** – range and appropriateness (1–2 sentences, plain language)
3. **Grammar** – accuracy and complexity (1–2 sentences, plain language)
4. **Fluency & Coherence** – flow, clarity, and organization (1–2 sentences)
5. **Pronunciation Notes** – based on patterns visible in the transcript
6. **Hiring Recommendation** – a clear, actionable statement

Keep the tone professional but accessible. Avoid linguistic jargon.`
}


app.post('/api/assess', async (c) => {
  const formData = await c.req.formData()
  const file = formData.get('file') as File | null
  const transcript = (formData.get('transcript') as string | null) ?? ''
  const provider = (formData.get('provider') as Provider | null) ?? 'openai'
  const model = (formData.get('model') as string | null) ?? 'gpt-4o'
  const candidateName = (formData.get('candidateName') as string | null) ?? ''
  const debug = formData.get('debug') === 'true'

  if (!file) return c.json({ error: 'No file provided' }, 400)
  if (!transcript.trim()) return c.json({ error: 'No transcript provided' }, 400)

  console.log(`[assess] provider=${provider} model=${model} file=${file.name} (${formatBytes(file.size)}) debug=${debug}`)

  const systemPrompt = buildSystemPrompt(candidateName)

  return streamSSE(c, async (stream) => {
    const log = (msg: string) => debug ? dbg(stream, msg) : Promise.resolve()

    try {
      await log(`START provider=${provider} model=${model} file="${file.name}" ${formatBytes(file.size)} type=${file.type}`)

      let assessmentText: string
      let transcriptOut: string

      if (provider === 'google') {
        let audioBytes: Uint8Array
        const mimeType = file.type

        if (VIDEO_TYPES.has(mimeType)) {
          await stream.writeSSE({ data: JSON.stringify({ stage: 'extracting_audio' }) })

          const uuid = randomUUID()
          const inputPath = join(tmpdir(), `${uuid}-input`)
          const outputPath = join(tmpdir(), `${uuid}-output.mp3`)

          try {
            await log(`writing video to disk: ${inputPath}`)
            const t0 = Date.now()
            const buffer = await file.arrayBuffer()
            await writeFile(inputPath, new Uint8Array(buffer))
            await log(`wrote ${formatBytes(buffer.byteLength)} in ${Date.now() - t0}ms`)

            await log(`running ffmpeg (mono 16 kHz mp3)…`)
            const { durationMs, stderr } = await extractAudio(inputPath, outputPath)

            // Flush all ffmpeg stderr lines after completion
            for (const line of stderr) {
              await log(`[ffmpeg] ${line}`)
            }
            await log(`ffmpeg done in ${durationMs}ms — ${stderr.length} lines`)

            const t2 = Date.now()
            const audioBuffer = await readFile(outputPath)
            audioBytes = new Uint8Array(audioBuffer)
            await log(`audio output: ${formatBytes(audioBuffer.byteLength)} read in ${Date.now() - t2}ms`)
          } finally {
            await unlink(inputPath).catch(() => {})
            await unlink(outputPath).catch(() => {})
          }
        } else {
          await log('audio file — skipping ffmpeg extraction')
          const t0 = Date.now()
          const buffer = await file.arrayBuffer()
          audioBytes = new Uint8Array(buffer)
          await log(`loaded ${formatBytes(buffer.byteLength)} in ${Date.now() - t0}ms`)
        }

        await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
        await log(`sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`)

        const t3 = Date.now()
        const { text, usage } = await generateText({
          model: google(model),
          messages: [
            {
              role: 'user',
              content: [
                { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
                {
                  type: 'text',
                  text: `Transcript:\n${transcript}\n\n${systemPrompt}

Respond in this exact format:
<transcript>
[verbatim lines from the candidate only]
</transcript>
<assessment>
[your CEFR assessment here]
</assessment>`,
                },
              ],
            },
          ],
        })
        await log(`${model} responded in ${Date.now() - t3}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`)

        const transcriptMatch = text.match(/<transcript>([\s\S]*?)<\/transcript>/)
        const assessmentMatch = text.match(/<assessment>([\s\S]*?)<\/assessment>/)
        transcriptOut = transcriptMatch?.[1]?.trim() ?? transcript
        assessmentText = assessmentMatch?.[1]?.trim() ?? text
      } else {
        // OpenAI: transcript-only
        await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
        await log(`sending transcript (${transcript.length} chars) to ${model}…`)

        const t0 = Date.now()
        const { text, usage } = await generateText({
          model: openai(model),
          system: systemPrompt,
          prompt: `Call transcript:\n\n${transcript}`,
        })
        await log(`${model} responded in ${Date.now() - t0}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`)

        transcriptOut = transcript
        assessmentText = text
      }

      await stream.writeSSE({
        data: JSON.stringify({
          stage: 'done',
          result: { transcript: transcriptOut, assessment: assessmentText, provider, model, candidateName },
        }),
      })
    } catch (err) {
      if (debug) await dbg(stream, `ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
      await stream.writeSSE({
        data: JSON.stringify({ error: err instanceof Error ? err.message : 'Assessment failed' }),
      })
    }
  })
})

const port = 8082
serve({ fetch: app.fetch, port }, () => {
  console.log(`API server running at http://localhost:${port}`)
})
