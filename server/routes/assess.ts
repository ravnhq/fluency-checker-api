import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { generateText } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { formatBytes } from '../../src/lib/format'
import {
  validateAssessForm,
  validateAssessR2Form,
  validateGrainAssess,
} from '../lib/validation'
import { buildSystemPrompt } from '../lib/prompt'
import { extractAudioFromVideo, extractAudioFromR2 } from '../lib/audio'
import { putObject } from '../lib/r2'
import { dbg } from '../lib/sse'
import {
  insertAssessment,
  setAssessmentR2Key,
  completeAssessment,
  failAssessment,
  getSetting,
} from '../db/repository'
import type { HonoEnv } from '../lib/types'

const GRAIN_API_BASE = 'https://api.grain.com/_/public-api/v2'
const GRAIN_API_VERSION = '2025-10-31'

const openrouter = createOpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY!,
})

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

/** Grain assessment — fetches audio from Grain */
async function runGrainAssessment(
  c: Context<HonoEnv>,
  opts: {
    userId: string
    grainRecordingId: string
    grainToken: string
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
    provider: 'openrouter',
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
        `START model=${model} source=${sourceType} — downloading recording from Grain…`,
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

      // Upload Grain recording to R2 for storage
      const r2Key = `recordings/${assessmentId}/${recordingName}.mp4`
      await log(`uploading to R2: ${r2Key}`)
      await putObject(r2Key, Buffer.from(downloadBuffer), downloadType)
      await setAssessmentR2Key(assessmentId, r2Key)
      await log('uploaded to R2')

      const audioBytes = await extractAudioFromR2(
        r2Key,
        downloadType,
        stream,
        log,
      )

      await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
      await log(
        `sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`,
      )

      const t0 = Date.now()
      const llmModel = openrouter(model)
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
          result: {
            transcript,
            assessment,
            provider: 'openrouter',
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
}

/** POST /assess — file upload flow */
app.post('/assess', async (c) => {
  const user = c.get('user')
  const contentType = c.req.header('content-type') ?? ''

  // JSON flow — either Grain or R2 upload
  if (contentType.includes('application/json')) {
    const body = await c.req.json()

    // Grain source flow
    if (body.sourceType === 'grain') {
      const { grainRecordingId, model, candidateName, debug } =
        validateGrainAssess(body)

      const grainToken = await getSetting('grain_api_token', user.id)
      if (!grainToken) {
        return c.json(
          { error: 'Grain is not configured. Add an API token in Settings.' },
          400,
        )
      }

      console.log(
        `[assess] model=${model} source=grain recordingId=${grainRecordingId} debug=${debug}`,
      )

      // Fetch plain-text transcript from Grain (Speaker: text format)
      const transcriptRes = await fetch(
        `${GRAIN_API_BASE}/recordings/${grainRecordingId}/transcript.txt`,
        {
          headers: {
            Authorization: `Bearer ${grainToken}`,
            'Public-Api-Version': GRAIN_API_VERSION,
          },
        },
      )
      if (!transcriptRes.ok) {
        return c.json(
          {
            error: `Failed to fetch Grain transcript: ${transcriptRes.status}`,
          },
          502,
        )
      }
      const transcript = await transcriptRes.text()

      if (!transcript.trim()) {
        return c.json(
          { error: 'Grain recording has no transcript content' },
          400,
        )
      }

      return runGrainAssessment(c, {
        userId: user.id,
        grainRecordingId,
        grainToken,
        model,
        candidateName,
        transcript,
        sourceType: 'grain',
        debug,
      })
    }

    // R2 upload flow — file already uploaded to R2 by the browser
    const {
      objectKey,
      originalFileName,
      contentType: fileContentType,
      transcript,
      model,
      candidateName,
      debug,
    } = validateAssessR2Form(body)

    console.log(
      `[assess] model=${model} source=r2 key=${objectKey} debug=${debug}`,
    )

    const systemPrompt = buildSystemPrompt(candidateName)

    const assessmentId = crypto.randomUUID()
    await insertAssessment({
      id: assessmentId,
      userId: user.id,
      candidateName,
      provider: 'openrouter',
      model,
      recordingFileName: originalFileName,
      hasTranscript: !!transcript,
      recordingR2Key: objectKey,
    })

    return streamSSE(c, async (stream) => {
      const log = (msg: string) =>
        debug ? dbg(stream, msg) : Promise.resolve()

      try {
        await stream.writeSSE({
          data: JSON.stringify({ stage: 'created', assessmentId }),
        })

        await log(
          `START model=${model} file="${originalFileName}" source=r2 key=${objectKey} type=${fileContentType}`,
        )

        const audioBytes = await extractAudioFromR2(
          objectKey,
          fileContentType,
          stream,
          log,
        )

        await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
        await log(
          `sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`,
        )

        const t0 = Date.now()
        const llmModel = openrouter(model)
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

        const assessment = extractJSON(text)
        await completeAssessment(assessmentId, JSON.stringify(assessment))

        await stream.writeSSE({
          data: JSON.stringify({
            stage: 'done',
            assessmentId,
            result: {
              transcript,
              assessment,
              provider: 'openrouter',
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
  }

  // Legacy multipart upload flow (backward compat)
  const formData = await c.req.formData()
  const { file, transcript, model, candidateName, debug } =
    validateAssessForm(formData)

  console.log(
    `[assess] model=${model} file=${file.name} (${formatBytes(file.size)}) debug=${debug} (legacy multipart)`,
  )

  const systemPrompt = buildSystemPrompt(candidateName)

  const assessmentId = crypto.randomUUID()
  await insertAssessment({
    id: assessmentId,
    userId: user.id,
    candidateName,
    provider: 'openrouter',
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
        `START model=${model} file="${file.name}" ${formatBytes(file.size)} type=${file.type}`,
      )

      const audioBytes = await extractAudioFromVideo(file, stream, log)

      await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
      await log(
        `sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`,
      )

      const t0 = Date.now()
      const llmModel = openrouter(model)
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

      const assessment = extractJSON(text)
      await completeAssessment(assessmentId, JSON.stringify(assessment))

      await stream.writeSSE({
        data: JSON.stringify({
          stage: 'done',
          assessmentId,
          result: {
            transcript,
            assessment,
            provider: 'openrouter',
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
