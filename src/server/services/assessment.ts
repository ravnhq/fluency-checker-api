import { generateObject } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { formatBytes } from '../../frontend/lib/format'
import {
  buildSystemPrompt,
  buildDeliveryPrompt,
  buildContentPrompt,
} from './prompt'
import {
  singleAssessmentSchema,
  deliverySchema,
  contentSchema,
} from './assessment-schema'
import type { SingleAssessment } from './assessment-schema'
import { extractAudioFromVideo, extractAudioFromR2 } from './audio'
import { putObjectStream, deleteObject } from './r2'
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

/**
 * Map raw infrastructure errors to short, user-safe messages.
 * The real error is always logged to the server console before this is called.
 */
export function toUserError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)

  // LLM / OpenRouter errors — checked before generic "not found" patterns
  if (/user not found/i.test(msg))
    return 'AI provider credentials are invalid — please contact support.'
  if (/model not found/i.test(msg))
    return 'The selected model is unavailable — please choose a different model.'
  if (/rate limit/i.test(msg))
    return 'AI provider rate limit reached — please try again in a moment.'

  // R2 / S3 credential or permission errors
  if (/signature|signing method|secret access key/i.test(msg))
    return 'Storage credentials are invalid — please contact support.'
  if (/access denied/i.test(msg))
    return 'Storage access denied — please contact support.'
  if (/NoSuchKey|key does not exist|not found/i.test(msg))
    return 'Recording file not found in storage.'
  if (/ECONNREFUSED|ENOTFOUND|socket hang up/i.test(msg))
    return 'Could not connect to storage — please try again.'

  // Grain API errors
  if (/failed to download grain/i.test(msg))
    return 'Failed to retrieve the Grain recording — check that it is still accessible.'
  if (/grain recording has no transcript/i.test(msg))
    return 'No transcript found for this Grain recording.'

  // ffmpeg
  if (/ffmpeg/i.test(msg))
    return 'Audio extraction failed — the recording format may not be supported.'

  // Generic fallback — safe, no internal detail
  return 'Assessment failed — please try again or contact support.'
}

const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const

/**
 * Compute the overall CEFR level as the median of all dimension levels.
 * With 9 dimensions the median is the 5th value when sorted.
 * If any dimension is missing, it is skipped.
 */
export function computeOverallLevel(
  scores: Record<string, { level: string } | undefined>,
): string {
  const levels = Object.values(scores)
    .filter(
      (s): s is { level: string } => s != null && typeof s.level === 'string',
    )
    .map((s) => CEFR_ORDER.indexOf(s.level as (typeof CEFR_ORDER)[number]))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b)

  if (levels.length === 0) return 'B1' // fallback
  const mid = Math.floor(levels.length / 2)
  // For even count, take the lower of the two middle values (conservative)
  const medianIdx =
    levels.length % 2 === 1
      ? levels[mid]
      : Math.min(levels[mid - 1], levels[mid])
  return CEFR_ORDER[medianIdx]
}

/**
 * Compute assessment confidence from dimension score spread.
 *
 * Wide spread = model is inconsistent across dimensions = less trustworthy overall level.
 * The B1/B2 boundary is additionally flagged regardless of spread — published research
 * shows B2 F1 = 0.68, meaning the model is wrong ~32% of the time at that boundary.
 *
 * Returns:
 *   'high'   — all dimensions within 1 CEFR level of each other
 *   'medium' — spread of 2 levels
 *   'low'    — spread ≥ 3 levels, or overall level is B1/B2 (hard boundary)
 */
export function computeConfidence(
  scores: Record<string, { level: string } | undefined>,
  overallLevel: string,
): 'high' | 'medium' | 'low' {
  const indices = Object.values(scores)
    .filter((s): s is { level: string } => s != null)
    .map((s) => CEFR_ORDER.indexOf(s.level as (typeof CEFR_ORDER)[number]))
    .filter((i) => i !== -1)

  if (indices.length === 0) return 'low'

  const spread = Math.max(...indices) - Math.min(...indices)

  // B1/B2 is the hardest boundary (F1=0.68) — always flag for human review
  if (overallLevel === 'B1' || overallLevel === 'B2') return 'low'

  if (spread <= 1) return 'high'
  if (spread <= 2) return 'medium'
  return 'low'
}

export type AssessmentPipeline = 'single' | 'dual'

interface BaseAssessOpts {
  assessmentId: string
  userId: string
  model: string
  candidateName: string
  transcript: string
  debug: boolean
  stream: SSEStream
  log: (msg: string) => Promise<void>
  pipeline?: AssessmentPipeline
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

export async function callLLM(
  model: string,
  audioBytes: Uint8Array,
  transcript: string,
  candidateName: string,
  log: (msg: string) => Promise<void>,
): Promise<SingleAssessment> {
  await log(
    `[single] sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`,
  )
  const t0 = Date.now()
  const { object, usage } = await generateObject({
    model: openrouter(model),
    schema: singleAssessmentSchema,
    messages: [
      { role: 'system', content: buildSystemPrompt(candidateName) },
      {
        role: 'user',
        content: [
          { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
          {
            type: 'text',
            text: `Auto-generated transcript (ASR output — may contain errors. For pronunciation, fluency, and accent dimensions: trust the audio recording, not this text):\n${transcript}`,
          },
        ],
      },
    ],
  })
  await log(
    `[single] done in ${Date.now() - t0}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`,
  )
  return object
}

/** Logs a generateObject failure with everything NoObjectGeneratedError exposes. */
function logCallFailure(
  label: string,
  err: unknown,
  attempt: number,
  attempts: number,
): void {
  const body = (err as Record<string, unknown>).responseBody
  // text/cause explain a schema mismatch; finishReason/usage explain an
  // empty generation (e.g. finishReason 'length' = hit the output token cap
  // before producing anything, vs a genuine provider-side failure).
  const text = (err as Record<string, unknown>).text
  const cause = (err as Record<string, unknown>).cause
  const finishReason = (err as Record<string, unknown>).finishReason
  const usage = (err as Record<string, unknown>).usage
  console.error(
    `[dual/${label}] call failed (attempt ${attempt}/${attempts}) — ${err instanceof Error ? err.message : String(err)}`,
    body ? `\n  body: ${String(body)}` : '',
    typeof text === 'string'
      ? `\n  raw text (first 2000 chars): ${text.slice(0, 2000)}`
      : '',
    cause ? `\n  cause: ${String(cause)}` : '',
    finishReason ? `\n  finishReason: ${String(finishReason)}` : '',
    usage ? `\n  usage: ${JSON.stringify(usage)}` : '',
  )
}

export async function attemptWithRetry<T>(
  label: string,
  factory: () => Promise<T>,
  log: (msg: string) => Promise<void>,
  attempts = 3,
): Promise<T> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await factory()
    } catch (err) {
      logCallFailure(label, err, attempt, attempts)
      if (attempt === attempts) throw err
      await log(`[dual/${label}] attempt ${attempt} failed — retrying…`)
    }
  }
  // Unreachable — the loop always either returns or throws on its last attempt.
  throw new Error(`[dual/${label}] exhausted retries`)
}

/**
 * Dual-call pipeline (recommendation #3 from docs/llm-configuration.md).
 *
 * Call 1 — delivery (audio only, no transcript):
 *   Scores: pronunciation, fluency, accent, interaction
 *   Eliminates transcript dominance entirely for the dimensions that live in the audio.
 *
 * Call 2 — content (transcript-primary):
 *   Scores: vocabulary, grammar, coherence, pragmatics, taskAchievement
 *
 * Both calls run in parallel. Results are merged and overallLevel is
 * recomputed from all 9 dimension scores.
 */
export async function callLLMDual(
  model: string,
  audioBytes: Uint8Array,
  transcript: string,
  candidateName: string,
  log: (msg: string) => Promise<void>,
): Promise<SingleAssessment> {
  await log(
    `[dual] starting delivery + content calls in parallel (${formatBytes(audioBytes.byteLength)} audio, ${transcript.length} chars transcript)`,
  )
  const t0 = Date.now()
  const llmModel = openrouter(model)

  // Up to 2 retries (3 attempts total): repeated local repro runs against
  // real ~9MB/50min audio confirm "the model did not return a response" is
  // an intermittent provider-side hiccup, not a hard size/duration limit —
  // it's reproduced inconsistently (same file: fails once, succeeds once,
  // fails-then-succeeds-on-retry once), so it isn't reliably reproducible
  // enough to chase further; extra retry headroom is the practical mitigation.
  const wrap = <T>(label: string, factory: () => Promise<T>): Promise<T> =>
    attemptWithRetry(label, factory, log)

  const [deliveryRes, contentRes] = await Promise.all([
    // Call 1 — audio only, delivery dimensions
    wrap('delivery', () =>
      generateObject({
        model: llmModel,
        schema: deliverySchema,
        messages: [
          { role: 'system', content: buildDeliveryPrompt(candidateName) },
          {
            role: 'user',
            content: [
              { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
            ],
          },
        ],
      }),
    ),
    // Call 2 — transcript only, content dimensions
    wrap('content', () =>
      generateObject({
        model: llmModel,
        schema: contentSchema,
        messages: [
          { role: 'system', content: buildContentPrompt(candidateName) },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Auto-generated transcript (ASR output — may contain errors):\n${transcript}`,
              },
            ],
          },
        ],
      }),
    ),
  ])

  await log(
    `[dual] done in ${Date.now() - t0}ms — delivery: ${deliveryRes.usage.outputTokens ?? '?'} out, content: ${contentRes.usage.outputTokens ?? '?'} out`,
  )

  const scores = { ...deliveryRes.object.scores, ...contentRes.object.scores }
  const summary = [
    deliveryRes.object.deliverySummary,
    contentRes.object.contentSummary,
  ]
    .filter(Boolean)
    .join(' ')
  const overallLevel = computeOverallLevel(
    scores,
  ) as SingleAssessment['overallLevel']
  const mistakes = [
    ...deliveryRes.object.mistakes,
    ...contentRes.object.mistakes,
  ]

  return { overallLevel, scores, summary, mistakes }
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
    pipeline = 'single',
  } = opts

  try {
    await stream.writeSSE({
      data: JSON.stringify({ stage: 'created', assessmentId }),
    })
    await log(
      `START model=${model} pipeline=${pipeline} file="${originalFileName}" source=r2 key=${objectKey} type=${contentType}`,
    )

    const audioBytes = await extractAudioFromR2(
      objectKey,
      contentType,
      stream,
      log,
    )

    await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
    const assessment =
      pipeline === 'dual'
        ? await callLLMDual(model, audioBytes, transcript, candidateName, log)
        : await callLLM(model, audioBytes, transcript, candidateName, log)

    const overallLevel = computeOverallLevel(assessment.scores)
    const confidence = computeConfidence(assessment.scores, overallLevel)
    const result = { ...assessment, overallLevel, confidence }
    await completeAssessment(assessmentId, JSON.stringify(result))

    await stream.writeSSE({
      data: JSON.stringify({
        stage: 'done',
        assessmentId,
        result: {
          transcript,
          assessment: result,
          provider: 'openrouter',
          model,
          candidateName,
        },
      }),
    })
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err)
    const stack = err instanceof Error ? (err.stack ?? rawMessage) : rawMessage
    const body = (err as Record<string, unknown>).responseBody
    // Log full detail server-side
    console.error(
      `[assess:${assessmentId}] FAILED — ${rawMessage}`,
      body ? `\n  responseBody: ${String(body)}` : '',
      `\n${stack}`,
    )
    // Store and surface a sanitised message to the UI
    const userMessage = toUserError(err)
    await failAssessment(assessmentId, userMessage)
    if (debug) await dbg(stream, `ERROR: ${stack}`)
    await stream.writeSSE({ data: JSON.stringify({ error: userMessage }) })
  } finally {
    // Always delete the R2 object — success or failure
    await deleteObject(objectKey).catch((e: Error) =>
      console.warn(
        `[assess:${assessmentId}] cleanup failed for ${objectKey}: ${e.message}`,
      ),
    )
    console.log(`[assess:${assessmentId}] cleanup done — deleted ${objectKey}`)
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
    pipeline = 'single',
  } = opts

  try {
    await stream.writeSSE({
      data: JSON.stringify({ stage: 'created', assessmentId }),
    })
    await log(
      `START model=${model} pipeline=${pipeline} file="${file.name}" ${formatBytes(file.size)} type=${file.type}`,
    )

    const audioBytes = await extractAudioFromVideo(file, stream, log)

    await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
    const assessment =
      pipeline === 'dual'
        ? await callLLMDual(model, audioBytes, transcript, candidateName, log)
        : await callLLM(model, audioBytes, transcript, candidateName, log)

    const overallLevel = computeOverallLevel(assessment.scores)
    const confidence = computeConfidence(assessment.scores, overallLevel)
    const result = { ...assessment, overallLevel, confidence }
    await completeAssessment(assessmentId, JSON.stringify(result))

    await stream.writeSSE({
      data: JSON.stringify({
        stage: 'done',
        assessmentId,
        result: {
          transcript,
          assessment: result,
          provider: 'openrouter',
          model,
          candidateName,
        },
      }),
    })
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err)
    const stack = err instanceof Error ? (err.stack ?? rawMessage) : rawMessage
    const body = (err as Record<string, unknown>).responseBody
    // Log full detail server-side
    console.error(
      `[assess:${assessmentId}] FAILED — ${rawMessage}`,
      body ? `\n  responseBody: ${String(body)}` : '',
      `\n${stack}`,
    )
    // Store and surface a sanitised message to the UI
    const userMessage = toUserError(err)
    await failAssessment(assessmentId, userMessage)
    if (debug) await dbg(stream, `ERROR: ${stack}`)
    await stream.writeSSE({ data: JSON.stringify({ error: userMessage }) })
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
    pipeline = 'single',
  } = opts

  // Track the R2 key so the finally block can delete it even if we fail mid-flight
  let r2Key: string | null = null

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

    const downloadType = downloadRes.headers.get('content-type') ?? 'video/mp4'
    if (!downloadRes.body)
      throw new Error('Grain download response has no body')

    r2Key = `recordings/${assessmentId}/grain-${grainRecordingId}.mp4`
    await log(`streaming Grain recording to R2: ${r2Key}`)
    await putObjectStream(r2Key, downloadRes.body, downloadType)
    await setAssessmentR2Key(assessmentId, r2Key)
    await log(`streamed to R2 (${downloadType})`)

    const audioBytes = await extractAudioFromR2(
      r2Key,
      downloadType,
      stream,
      log,
    )

    await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
    const assessment =
      pipeline === 'dual'
        ? await callLLMDual(model, audioBytes, transcript, candidateName, log)
        : await callLLM(model, audioBytes, transcript, candidateName, log)

    const overallLevel = computeOverallLevel(assessment.scores)
    const confidence = computeConfidence(assessment.scores, overallLevel)
    const result = { ...assessment, overallLevel, confidence }
    await completeAssessment(assessmentId, JSON.stringify(result))

    await stream.writeSSE({
      data: JSON.stringify({
        stage: 'done',
        assessmentId,
        result: {
          transcript,
          assessment: result,
          provider: 'openrouter',
          model,
          candidateName,
        },
      }),
    })
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err)
    const stack = err instanceof Error ? (err.stack ?? rawMessage) : rawMessage
    const body = (err as Record<string, unknown>).responseBody
    // Log full detail server-side
    console.error(
      `[assess:${assessmentId}] FAILED — ${rawMessage}`,
      body ? `\n  responseBody: ${String(body)}` : '',
      `\n${stack}`,
    )
    // Store and surface a sanitised message to the UI
    const userMessage = toUserError(err)
    await failAssessment(assessmentId, userMessage)
    if (debug) await dbg(stream, `ERROR: ${stack}`)
    await stream.writeSSE({ data: JSON.stringify({ error: userMessage }) })
  } finally {
    // Always delete the R2 object — success or failure — if one was created
    if (r2Key) {
      await deleteObject(r2Key).catch((e: Error) =>
        console.warn(
          `[assess:${assessmentId}] cleanup failed for ${r2Key}: ${e.message}`,
        ),
      )
      console.log(`[assess:${assessmentId}] cleanup done — deleted ${r2Key}`)
    }
  }
}
