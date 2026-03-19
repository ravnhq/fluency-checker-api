import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { generateText } from 'ai'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'
import { formatBytes } from '../../src/lib/format'
import { validateAssessForm, validateGrainAssess } from '../lib/validation'
import { buildSystemPrompt } from '../lib/prompt'
import { extractAudioFromVideo } from '../lib/audio'
import { dbg } from '../lib/sse'
import {
  insertAssessment,
  completeAssessment,
  failAssessment,
  getSetting,
} from '../db/repository'
import type { HonoEnv } from '../lib/types'

const GRAIN_API_BASE = 'https://api.grain.com/_/public-api/v2'
const GRAIN_API_VERSION = '2025-10-31'

const app = new Hono<HonoEnv>()

/** Strip markdown code fences and extract JSON from LLM response text */
function extractJSON(text: string): unknown {
  // Try to find JSON in <assessment> tags first (Google path)
  const tagMatch = text.match(/<assessment>([\s\S]*?)<\/assessment>/)
  const raw = tagMatch ? tagMatch[1].trim() : text.trim()

  // Strip markdown code fences if present
  const fenceMatch = raw.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/m)
  const jsonStr = fenceMatch ? fenceMatch[1].trim() : raw

  return JSON.parse(jsonStr)
}


/** Grain assessment — fetches audio from Grain for Google, transcript-only for OpenAI */
async function runGrainAssessment(
  c: Context<HonoEnv>,
  opts: {
    userId: string
    grainRecordingId: string
    grainToken: string
    provider: string
    model: string
    candidateName: string
    transcript: string
    sourceType: string
    debug: boolean
  },
) {
  const {
    userId,
    grainRecordingId,
    grainToken,
    provider,
    model,
    candidateName,
    transcript,
    sourceType,
    debug,
  } = opts
  const systemPrompt = buildSystemPrompt(candidateName)
  const recordingName = `grain-${grainRecordingId}`

  const assessmentId = crypto.randomUUID()
  await insertAssessment({
    id: assessmentId,
    userId,
    candidateName,
    provider,
    model,
    recordingFileName: recordingName,
    hasTranscript: true,
    sourceType,
  })

  return streamSSE(c, async (stream) => {
    const log = (msg: string) => (debug ? dbg(stream, msg) : Promise.resolve())

    try {
      await stream.writeSSE({
        data: JSON.stringify({ stage: 'created', assessmentId }),
      })

      let responseText: string

      // Download audio from Grain for accent/pronunciation/fluency evaluation
      await log(
        `START provider=${provider} model=${model} source=${sourceType} — downloading recording from Grain…`,
      )

      const downloadRes = await fetch(
        `${GRAIN_API_BASE}/recordings/${grainRecordingId}/download`,
        {
          headers: {
            Authorization: `Bearer ${grainToken}`,
            'Public-Api-Version': GRAIN_API_VERSION,
          },
        },
      )
      if (!downloadRes.ok) {
        throw new Error(
          `Failed to download Grain recording: ${downloadRes.status}`,
        )
      }

      const downloadBuffer = await downloadRes.arrayBuffer()
      const downloadType =
        downloadRes.headers.get('content-type') ?? 'video/mp4'
      await log(
        `downloaded ${formatBytes(downloadBuffer.byteLength)} (${downloadType}) from Grain`,
      )

      // Wrap in a File so extractAudioFromVideo can process it
      const file = new File(
        [downloadBuffer],
        `${recordingName}.mp4`,
        { type: downloadType },
      )

      const audioBytes = await extractAudioFromVideo(file, stream, log)

      await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
      await log(
        `sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`,
      )

      const t0 = Date.now()
      const llmModel = provider === 'google' ? google(model) : openai(model)
      const { text, usage } = await generateText({
        model: llmModel,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
              {
                type: 'text',
                text: `Transcript:\n${transcript}\n\n${systemPrompt}`,
              },
            ],
          },
        ],
      })
      await log(
        `${model} responded in ${Date.now() - t0}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`,
      )

      responseText = text

      const assessment = extractJSON(responseText)
      await completeAssessment(assessmentId, JSON.stringify(assessment))

      await stream.writeSSE({
        data: JSON.stringify({
          stage: 'done',
          assessmentId,
          result: { transcript, assessment, provider, model, candidateName },
        }),
      })
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Assessment failed'
      await failAssessment(assessmentId, errorMessage)

      if (debug)
        await dbg(
          stream,
          `ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
        )
      await stream.writeSSE({
        data: JSON.stringify({ error: errorMessage }),
      })
    }
  })
}

/** POST /assess — file upload flow */
app.post('/assess', async (c) => {
  const user = c.get('user')
  const contentType = c.req.header('content-type') ?? ''

  // Grain JSON flow
  if (contentType.includes('application/json')) {
    const body = await c.req.json()
    const { grainRecordingId, provider, model, candidateName, debug } =
      validateGrainAssess(body)

    const grainToken = await getSetting('grain_api_token', user.id)
    if (!grainToken) {
      return c.json(
        { error: 'Grain is not configured. Add an API token in Settings.' },
        400,
      )
    }

    console.log(
      `[assess] provider=${provider} model=${model} source=grain recordingId=${grainRecordingId} debug=${debug}`,
    )

    // Fetch plain-text transcript from Grain (Speaker: text format)
    const transcriptRes = await fetch(
      `${GRAIN_API_BASE}/recordings/${grainRecordingId}/transcript.txt`,
      { headers: { Authorization: `Bearer ${grainToken}`, 'Public-Api-Version': GRAIN_API_VERSION } },
    )
    if (!transcriptRes.ok) {
      return c.json(
        { error: `Failed to fetch Grain transcript: ${transcriptRes.status}` },
        502,
      )
    }
    const transcript = await transcriptRes.text()

    if (!transcript.trim()) {
      return c.json({ error: 'Grain recording has no transcript content' }, 400)
    }

    return runGrainAssessment(c, {
      userId: user.id,
      grainRecordingId,
      grainToken,
      provider,
      model,
      candidateName,
      transcript,
      sourceType: 'grain',
      debug,
    })
  }

  // Upload flow (existing)
  const formData = await c.req.formData()
  const { file, transcript, provider, model, candidateName, debug } =
    validateAssessForm(formData)

  console.log(
    `[assess] provider=${provider} model=${model} file=${file.name} (${formatBytes(file.size)}) debug=${debug}`,
  )

  const systemPrompt = buildSystemPrompt(candidateName)

  const assessmentId = crypto.randomUUID()
  await insertAssessment({
    id: assessmentId,
    userId: user.id,
    candidateName,
    provider,
    model,
    recordingFileName: file.name,
    hasTranscript: !!transcript,
  })

  return streamSSE(c, async (stream) => {
    const log = (msg: string) => (debug ? dbg(stream, msg) : Promise.resolve())

    try {
      await stream.writeSSE({
        data: JSON.stringify({ stage: 'created', assessmentId }),
      })

      await log(
        `START provider=${provider} model=${model} file="${file.name}" ${formatBytes(file.size)} type=${file.type}`,
      )

      let responseText: string
      let transcriptOut: string

      const audioBytes = await extractAudioFromVideo(file, stream, log)

      await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
      await log(
        `sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`,
      )

      const t0 = Date.now()
      const llmModel = provider === 'google' ? google(model) : openai(model)
      const { text, usage } = await generateText({
        model: llmModel,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
              {
                type: 'text',
                text: `Transcript:\n${transcript}\n\n${systemPrompt}`,
              },
            ],
          },
        ],
      })
      await log(
        `${model} responded in ${Date.now() - t0}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`,
      )

      transcriptOut = transcript
      responseText = text

      const assessment = extractJSON(responseText)
      await completeAssessment(assessmentId, JSON.stringify(assessment))

      await stream.writeSSE({
        data: JSON.stringify({
          stage: 'done',
          assessmentId,
          result: {
            transcript: transcriptOut,
            assessment,
            provider,
            model,
            candidateName,
          },
        }),
      })
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Assessment failed'
      await failAssessment(assessmentId, errorMessage)

      if (debug)
        await dbg(
          stream,
          `ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
        )
      await stream.writeSSE({
        data: JSON.stringify({ error: errorMessage }),
      })
    }
  })
})

export default app
