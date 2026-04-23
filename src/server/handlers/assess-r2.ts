import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { validateAssessR2Form } from '../lib/validation'
import { insertAssessment, consumeUploadIntent } from '../db/repository'
import { dbg } from '../lib/sse'
import { runR2Assessment } from '../services/assessment'
import type { HonoEnv } from '../types/index'

export async function handleAssessR2(c: Context<HonoEnv>): Promise<Response> {
  const user = c.get('user')
  const body = await c.req.json()

  const {
    objectKey,
    originalFileName,
    transcript,
    model,
    candidateName,
    debug,
    pipeline,
  } = validateAssessR2Form(body)

  const intent = await consumeUploadIntent(objectKey, user.id)
  if (!intent) {
    return c.json(
      { error: 'Invalid or expired upload — request a new upload URL' },
      403,
    )
  }
  const fileContentType = intent.contentType

  const assessmentId = crypto.randomUUID()
  console.log(
    `[assess/r2] id=${assessmentId} userId=${user.id} model=${model} key=${objectKey} debug=${debug}`,
  )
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
    const log = async (msg: string) => {
      console.log(`[assess/r2:${assessmentId}] ${msg}`)
      if (debug) await dbg(stream, msg)
    }
    await runR2Assessment({
      assessmentId,
      userId: user.id,
      model,
      candidateName,
      transcript,
      objectKey,
      originalFileName,
      contentType: fileContentType,
      debug,
      pipeline,
      stream,
      log,
    })
  })
}
