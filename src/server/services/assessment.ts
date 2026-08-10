import { generateObject, generateText } from 'ai'
import type { LanguageModel, ModelMessage } from 'ai'
import type { z } from 'zod'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { jsonrepair } from 'jsonrepair'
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
 * @openrouter/ai-sdk-provider always translates generateObject()'s schema
 * into `response_format: {type: 'json_schema', ...}` — OpenAI's audio-preview
 * chat models (gpt-audio / gpt-4o-audio*) don't support Structured Outputs
 * and reject that request shape outright.
 */
const NO_STRUCTURED_OUTPUT_MODELS = [
  /^openai\/gpt-audio\b/,
  /^openai\/gpt-4o-audio\b/,
]

function supportsStructuredOutput(model: string): boolean {
  return !NO_STRUCTURED_OUTPUT_MODELS.some((re) => re.test(model))
}

/**
 * The dual pipeline's delivery call sends audio with no text content —
 * OpenAI's audio-preview family rejects that ("requires that either input
 * content or output modality contain audio"), because @openrouter/ai-sdk-provider
 * has no way to send the modalities/audio params this API expects whenever a
 * message contains audio (confirmed: adding a trivial text part alongside the
 * audio does not resolve it, so this isn't about message shape). Same model
 * family as supportsStructuredOutput, for the same underlying reason — no
 * request-shape workaround exists in this provider version.
 */
export function supportsDualPipeline(model: string): boolean {
  return !NO_STRUCTURED_OUTPUT_MODELS.some((re) => re.test(model))
}

/** Downgrades 'dual' to 'single' for models that can't do the dual pipeline's audio-only delivery call. */
async function resolvePipeline(
  model: string,
  pipeline: 'single' | 'dual',
  log: (msg: string) => Promise<void>,
): Promise<'single' | 'dual'> {
  if (pipeline === 'dual' && !supportsDualPipeline(model)) {
    await log(
      `[pipeline] ${model} does not support the dual pipeline — falling back to single`,
    )
    return 'single'
  }
  return pipeline
}

/**
 * Wraps generateObject(), falling back to plain generateText() + manual
 * JSON parsing for models that reject `response_format: json_schema` (see
 * supportsStructuredOutput above). Note: `generateText`'s own `output` /
 * `experimental_output` (Output.object()) option still sets `responseFormat`
 * under the hood and hits the exact same provider error — it is NOT a
 * response_format-free path. The only way to avoid response_format entirely
 * is to omit `output` altogether and parse the raw text ourselves; our
 * system prompts already spell out the exact JSON shape to return.
 */
export async function generateAssessmentObject<T>(opts: {
  model: string
  llmModel: LanguageModel
  schema: z.ZodType<T>
  messages: ModelMessage[]
}): Promise<{
  object: T
  usage: { inputTokens?: number; outputTokens?: number }
}> {
  if (supportsStructuredOutput(opts.model)) {
    return generateObject({
      model: opts.llmModel,
      schema: opts.schema,
      messages: opts.messages,
    })
  }
  const { text, usage } = await generateText({
    model: opts.llmModel,
    messages: opts.messages,
  })
  const jsonText = text
    .trim()
    .replace(/^```(?:json)?\n?/, '')
    .replace(/\n?```$/, '')
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    // Without response_format enforcement, models occasionally emit
    // near-valid JSON — an unescaped literal quote inside a summary string,
    // an invalid `\'` escape, a missing closing brace. jsonrepair fixes the
    // common cases; if it still can't parse, fall through to the original
    // text in the error below for debugging.
    try {
      parsed = JSON.parse(jsonrepair(jsonText))
    } catch (err) {
      throw new Error(
        `Model response was not valid JSON (${opts.model}): ${err instanceof Error ? err.message : String(err)}\nRaw text (first 2000 chars): ${text.slice(0, 2000)}`,
      )
    }
  }
  // Without response_format enforcement the model sometimes omits an array
  // field entirely when it judges it empty (e.g. zero mistakes for a
  // flawless speaker) rather than sending `[]` — default it before validating.
  if (
    parsed !== null &&
    typeof parsed === 'object' &&
    !('mistakes' in parsed)
  ) {
    ;(parsed as Record<string, unknown>).mistakes = []
  }
  return { object: opts.schema.parse(parsed), usage }
}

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
 * Score ranges that must be respected per CEFR level — mirrors the identical
 * table hardcoded in system-prompt.txt / system-prompt-content.txt /
 * system-prompt-delivery.txt. Single source of truth for score→band mapping
 * (evals/lib/runner.ts imports this rather than keeping its own copy).
 */
export const SCORE_RANGES: Record<
  (typeof CEFR_ORDER)[number],
  [number, number]
> = {
  A1: [5, 19],
  A2: [20, 39],
  B1: [40, 59],
  B2: [60, 74],
  C1: [75, 89],
  C2: [90, 100],
}

/** Maps a numeric 0-100 score to its CEFR_ORDER index, clamping out-of-range values. */
export function scoreToLevelIndex(score: number): number {
  const idx = CEFR_ORDER.findIndex(
    (level) =>
      score >= SCORE_RANGES[level][0] && score <= SCORE_RANGES[level][1],
  )
  if (idx !== -1) return idx
  return score < SCORE_RANGES.A1[0] ? 0 : CEFR_ORDER.length - 1
}

/**
 * Compute the overall CEFR level as a bounded blend of the median-of-labels
 * (the original, inflation-vetted default) and the mean-of-numeric-scores.
 *
 * Why not median alone: CEFR `level` is a monotonic step function of `score`
 * (same boundaries as SCORE_RANGES above), so median-of-scores would pick the
 * same dimension as median-of-labels — not a meaningfully different signal.
 * The mean is the one aggregate that uses magnitude, not rank: it can tell
 * "6 of 11 dimensions labeled one band low, clustered at the TOP of that
 * band" apart from the same 6 sitting at the bottom — information a pure
 * ordinal median discards, and the mechanism by which a genuine top-band
 * candidate can still get bucketed into the wrong band because a bare
 * ordinal majority controls the whole result.
 *
 * Deliberately bounded to [medianIdx, medianIdx + 1]: the mean can pull the
 * result up by at most one band above the median, and never below it. Every
 * case where the median already lands at ≤B2 (i.e. every inflation-guard
 * fixture today) is therefore mathematically incapable of exceeding one band
 * above that — this cannot regress the "does not inflate to C1+" checks, not
 * just empirically unlikely to.
 *
 * With 9 dimensions the median is the 5th value when sorted; with an even
 * count, the lower of the two middle values is used (conservative) — though
 * every schema in this codebase (9-dim single-call, 11-dim merged dual) has
 * an odd dimension count today, so that branch is unreachable in practice
 * (see the dimension-count test in assessment.test.ts, which exists so a
 * future dimension addition/removal makes this branch live again visibly,
 * rather than silently inheriting a tie-break tuned for the opposite
 * (inflation) threat model).
 *
 * If any dimension is missing, it is skipped. If no dimension carries a
 * numeric `score`, falls back to the median alone.
 */
export function computeOverallLevel(
  scores: Record<string, { level: string; score?: number } | undefined>,
): string {
  const entries = Object.values(scores).filter(
    (s): s is { level: string; score?: number } =>
      s != null && typeof s.level === 'string',
  )

  const levels = entries
    .map((s) => CEFR_ORDER.indexOf(s.level as (typeof CEFR_ORDER)[number]))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b)

  if (levels.length === 0) return 'B1' // fallback
  const mid = Math.floor(levels.length / 2)
  // For even count, take the lower of the two middle values (conservative).
  const medianIdx =
    levels.length % 2 === 1
      ? levels[mid]
      : Math.min(levels[mid - 1], levels[mid])

  const numericScores = entries
    .map((s) => s.score)
    .filter((s): s is number => typeof s === 'number')

  if (numericScores.length === 0) return CEFR_ORDER[medianIdx]

  const meanScore =
    numericScores.reduce((sum, s) => sum + s, 0) / numericScores.length
  const meanScoreIdx = scoreToLevelIndex(meanScore)

  const cappedMeanIdx = Math.min(meanScoreIdx, medianIdx + 1)
  const finalIdx = Math.max(medianIdx, cappedMeanIdx)

  return CEFR_ORDER[finalIdx]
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

/**
 * Synthesizes a holistic "what's holding you back from the next level"
 * paragraph — sourced from the English team's own manual rubric (see
 * docs/llm-configuration.md). No extra LLM call: the dual pipeline's delivery
 * and content calls run in parallel with no shared context, so nothing is
 * positioned to write a cross-dimension synthesis directly, and a third
 * synthesis call would add latency/cost/another failure point to a pipeline
 * chosen specifically for speed and accuracy.
 *
 * Picks the `count` lowest-*scoring* dimensions (numeric score, not just CEFR
 * band, for finer tie-breaking) and joins their own `nextLevelGuidance`
 * sentences. Dimensions missing `nextLevelGuidance` (e.g. from the legacy
 * single-call pipeline, where it's optional) are skipped rather than
 * producing a broken sentence.
 */
export function computeNextLevelGuidance(
  scores: Record<
    string,
    { score: number; nextLevelGuidance?: string } | undefined
  >,
  count = 3,
): string | undefined {
  const entries = Object.entries(scores)
    .filter(
      (
        entry,
      ): entry is [string, { score: number; nextLevelGuidance: string }] =>
        entry[1] != null && typeof entry[1].nextLevelGuidance === 'string',
    )
    .sort((a, b) => a[1].score - b[1].score)
    .slice(0, count)

  if (entries.length === 0) return undefined

  return entries.map(([, dim]) => dim.nextLevelGuidance).join(' ')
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
  const { object, usage } = await generateAssessmentObject({
    model,
    llmModel: openrouter(model),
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
      generateAssessmentObject({
        model,
        llmModel,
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
      generateAssessmentObject({
        model,
        llmModel,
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
    const effectivePipeline = await resolvePipeline(model, pipeline, log)
    const assessment =
      effectivePipeline === 'dual'
        ? await callLLMDual(model, audioBytes, transcript, candidateName, log)
        : await callLLM(model, audioBytes, transcript, candidateName, log)

    const overallLevel = computeOverallLevel(assessment.scores)
    const confidence = computeConfidence(assessment.scores, overallLevel)
    const nextLevelGuidance = computeNextLevelGuidance(assessment.scores)
    const result = {
      ...assessment,
      overallLevel,
      confidence,
      nextLevelGuidance,
    }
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
    const effectivePipeline = await resolvePipeline(model, pipeline, log)
    const assessment =
      effectivePipeline === 'dual'
        ? await callLLMDual(model, audioBytes, transcript, candidateName, log)
        : await callLLM(model, audioBytes, transcript, candidateName, log)

    const overallLevel = computeOverallLevel(assessment.scores)
    const confidence = computeConfidence(assessment.scores, overallLevel)
    const nextLevelGuidance = computeNextLevelGuidance(assessment.scores)
    const result = {
      ...assessment,
      overallLevel,
      confidence,
      nextLevelGuidance,
    }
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
    const effectivePipeline = await resolvePipeline(model, pipeline, log)
    const assessment =
      effectivePipeline === 'dual'
        ? await callLLMDual(model, audioBytes, transcript, candidateName, log)
        : await callLLM(model, audioBytes, transcript, candidateName, log)

    const overallLevel = computeOverallLevel(assessment.scores)
    const confidence = computeConfidence(assessment.scores, overallLevel)
    const nextLevelGuidance = computeNextLevelGuidance(assessment.scores)
    const result = {
      ...assessment,
      overallLevel,
      confidence,
      nextLevelGuidance,
    }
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
