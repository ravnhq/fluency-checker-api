import {
  callLLM,
  callLLMDual,
  computeOverallLevel,
  computeConfidence,
  toUserError,
} from './assessment'
import { extractAudioFromGCS } from './audio'
import { deleteObject } from './gcs'
import {
  setExternalAssessmentStage,
  completeExternalAssessment,
  failExternalAssessment,
} from '../db/external-repository'
import type { SSEStream } from '../lib/sse'

// There is no live SSE connection for job-based external processing.
// extractAudioFromGCS only ever calls stream.writeSSE() once, to announce
// the extracting_audio stage — a stage this path already tracks via the DB
// row instead, so a no-op sink is safe here. Only .writeSSE is ever invoked
// on this object by the functions we call, so the cast is safe.
const NOOP_STREAM = { writeSSE: async () => {} } as unknown as SSEStream

/**
 * Everything AI-SDK errors (NoObjectGeneratedError etc.) can carry beyond
 * `err.message`, joined into one string for the internal-only `debugInfo`
 * column — see external-schema.ts's comment on why this is separate from
 * the sanitised `error` field callers see.
 */
function buildDebugInfo(err: unknown, rawMessage: string): string {
  const parts = [rawMessage]
  if (err instanceof Error && err.stack) parts.push(err.stack)
  const record = err as Record<string, unknown>
  if (typeof record.text === 'string') {
    parts.push(`raw text (first 2000 chars): ${record.text.slice(0, 2000)}`)
  }
  if (record.cause) parts.push(`cause: ${String(record.cause)}`)
  if (record.finishReason) parts.push(`finishReason: ${String(record.finishReason)}`)
  if (record.usage) parts.push(`usage: ${JSON.stringify(record.usage)}`)
  if (record.responseBody) parts.push(`responseBody: ${String(record.responseBody)}`)
  return parts.join('\n')
}

export interface RunExternalAssessmentOpts {
  jobId: string
  objectKey: string
  contentType: string
  transcript: string
  model: string
  pipeline: 'single' | 'dual'
}

/**
 * Runs the full assess pipeline for one external job and persists the
 * outcome to externalAssessments. Called directly by services/external-queue
 * today; when the real Cloud Tasks queue is wired up, this becomes the body
 * of the internal, Cloud-Tasks-triggered processing endpoint instead.
 */
export async function runExternalAssessment(
  opts: RunExternalAssessmentOpts,
): Promise<void> {
  const { jobId, objectKey, contentType, transcript, model, pipeline } = opts
  const log = async (msg: string) => {
    console.log(`[external:${jobId}] ${msg}`)
  }

  try {
    await setExternalAssessmentStage(jobId, 'processing_audio')
    const audioBytes = await extractAudioFromGCS(
      objectKey,
      contentType,
      NOOP_STREAM,
      log,
    )

    await setExternalAssessmentStage(jobId, 'processing_assessment')
    const assessment =
      pipeline === 'dual'
        ? await callLLMDual(model, audioBytes, transcript, '', log)
        : await callLLM(model, audioBytes, transcript, '', log)

    const overallLevel = computeOverallLevel(assessment.scores)
    const confidence = computeConfidence(assessment.scores, overallLevel)
    const result = { ...assessment, overallLevel, confidence }

    await completeExternalAssessment(jobId, JSON.stringify(result))
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err)
    console.error(`[external:${jobId}] FAILED — ${rawMessage}`)
    await failExternalAssessment(
      jobId,
      toUserError(err),
      buildDebugInfo(err, rawMessage),
    )
  } finally {
    await deleteObject(objectKey).catch((e: Error) =>
      console.warn(
        `[external:${jobId}] cleanup failed for ${objectKey}: ${e.message}`,
      ),
    )
  }
}
