import { generateText } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { formatBytes } from '../../frontend/lib/format'
import { buildSystemPrompt } from './prompt'
import { extractAudioFromVideo, extractAudioFromR2 } from './audio'
import { putObject, deleteObject } from './r2'
import { dbg } from '../lib/sse'
import {
  setAssessmentR2Key,
  completeAssessment,
  failAssessment,
} from '../db/repository'
import { env } from '../config/env'
import { GRAIN_API_BASE, GRAIN_API_VERSION } from './grain'
import type { SSEStream } from '../lib/sse'

const openrouter = createOpenRouter({
  apiKey: env.OPENROUTER_API_KEY,
})

/** Strip markdown code fences and extract JSON from LLM response text */
export function extractJSON(text: string): unknown {
  const tagMatch = text.match(/<assessment>([\s\S]*?)<\/assessment>/)
  const raw = tagMatch ? tagMatch[1].trim() : text.trim()

  const fenceMatch = raw.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/m)
  const jsonStr = fenceMatch ? fenceMatch[1].trim() : raw

  return JSON.parse(jsonStr)
}

interface BaseAssessOpts {
  assessmentId: string
  userId: string
  model: string
  candidateName: string
  transcript: string
  debug: boolean
  stream: SSEStream
  log: (msg: string) => Promise<void>
}

export interface RunR2AssessmentOpts extends BaseAssessOpts {
  objectKey: string
  originalFileName: string
  contentType: string
}

export interface RunMultipartAssessmentOpts extends BaseAssessOpts {
  file: File
}

export interface RunGrainAssessmentOpts extends BaseAssessOpts {
  grainRecordingId: string
  grainToken: string
  sourceType: string
}

async function callLLM(
  model: string,
  audioBytes: Uint8Array,
  transcript: string,
  candidateName: string,
  log: (msg: string) => Promise<void>,
): Promise<string> {
  const systemPrompt = buildSystemPrompt(candidateName)
  await log(
    `sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`,
  )
  const t0 = Date.now()
  const llmModel = openrouter(model)
  const { text, usage } = await generateText({
    model: llmModel,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: [
          { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
          {
            type: 'text',
            text: `Transcript:\n${transcript}`,
          },
        ],
      },
    ],
  })
  await log(
    `${model} responded in ${Date.now() - t0}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`,
  )
  return text
}

export async function runR2Assessment(
  opts: RunR2AssessmentOpts,
): Promise<void> {
  const {
    assessmentId,
    model,
    candidateName,
    transcript,
    objectKey,
    originalFileName,
    contentType,
    debug,
    stream,
    log,
  } = opts

  try {
    await stream.writeSSE({
      data: JSON.stringify({ stage: 'created', assessmentId }),
    })
    await log(
      `START model=${model} file="${originalFileName}" source=r2 key=${objectKey} type=${contentType}`,
    )

    const audioBytes = await extractAudioFromR2(objectKey, contentType, stream, log)

    await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
    const text = await callLLM(model, audioBytes, transcript, candidateName, log)

    await deleteObject(objectKey).catch((e: Error) =>
      console.warn(`[cleanup] failed to delete R2 object ${objectKey}:`, e.message),
    )

    const assessment = extractJSON(text)
    await completeAssessment(assessmentId, JSON.stringify(assessment))

    await stream.writeSSE({
      data: JSON.stringify({
        stage: 'done',
        assessmentId,
        result: { transcript, assessment, provider: 'openrouter', model, candidateName },
      }),
    })
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Assessment failed'
    await failAssessment(assessmentId, errorMessage)
    if (debug)
      await dbg(
        stream,
        `ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
      )
    await stream.writeSSE({ data: JSON.stringify({ error: errorMessage }) })
  }
}

export async function runMultipartAssessment(
  opts: RunMultipartAssessmentOpts,
): Promise<void> {
  const {
    assessmentId,
    model,
    candidateName,
    transcript,
    file,
    debug,
    stream,
    log,
  } = opts

  try {
    await stream.writeSSE({
      data: JSON.stringify({ stage: 'created', assessmentId }),
    })
    await log(
      `START model=${model} file="${file.name}" ${formatBytes(file.size)} type=${file.type}`,
    )

    const audioBytes = await extractAudioFromVideo(file, stream, log)

    await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
    const text = await callLLM(model, audioBytes, transcript, candidateName, log)

    const assessment = extractJSON(text)
    await completeAssessment(assessmentId, JSON.stringify(assessment))

    await stream.writeSSE({
      data: JSON.stringify({
        stage: 'done',
        assessmentId,
        result: { transcript, assessment, provider: 'openrouter', model, candidateName },
      }),
    })
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Assessment failed'
    await failAssessment(assessmentId, errorMessage)
    if (debug)
      await dbg(
        stream,
        `ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
      )
    await stream.writeSSE({ data: JSON.stringify({ error: errorMessage }) })
  }
}

export async function runGrainAssessment(
  opts: RunGrainAssessmentOpts,
): Promise<void> {
  const {
    assessmentId,
    userId: _userId,
    model,
    candidateName,
    transcript,
    grainRecordingId,
    grainToken,
    sourceType,
    debug,
    stream,
    log,
  } = opts

  try {
    await stream.writeSSE({
      data: JSON.stringify({ stage: 'created', assessmentId }),
    })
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
    const downloadType = downloadRes.headers.get('content-type') ?? 'video/mp4'
    await log(
      `downloaded ${formatBytes(downloadBuffer.byteLength)} (${downloadType}) from Grain`,
    )

    const r2Key = `recordings/${assessmentId}/grain-${grainRecordingId}.mp4`
    await log(`uploading to R2: ${r2Key}`)
    await putObject(r2Key, Buffer.from(downloadBuffer), downloadType)
    await setAssessmentR2Key(assessmentId, r2Key)
    await log('uploaded to R2')

    const audioBytes = await extractAudioFromR2(r2Key, downloadType, stream, log)

    await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
    const text = await callLLM(model, audioBytes, transcript, candidateName, log)

    await deleteObject(r2Key).catch((e: Error) =>
      console.warn(`[cleanup] failed to delete R2 object ${r2Key}:`, e.message),
    )

    const assessment = extractJSON(text)
    await completeAssessment(assessmentId, JSON.stringify(assessment))

    await stream.writeSSE({
      data: JSON.stringify({
        stage: 'done',
        assessmentId,
        result: { transcript, assessment, provider: 'openrouter', model, candidateName },
      }),
    })
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Assessment failed'
    await failAssessment(assessmentId, errorMessage)
    if (debug)
      await dbg(
        stream,
        `ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
      )
    await stream.writeSSE({ data: JSON.stringify({ error: errorMessage }) })
  }
}
