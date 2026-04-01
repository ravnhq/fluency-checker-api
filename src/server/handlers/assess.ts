import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { formatBytes } from '../../frontend/lib/format'
import {
  validateAssessForm,
  validateAssessR2Form,
  validateGrainAssess,
} from '../lib/validation'
import { insertAssessment, consumeUploadIntent } from '../db/repository'
import { dbg } from '../lib/sse'
import { getGrainToken, GRAIN_API_BASE, GRAIN_API_VERSION } from '../services/grain'
import {
  runR2Assessment,
  runMultipartAssessment,
  runGrainAssessment,
} from '../services/assessment'
import type { HonoEnv } from '../types/index'

export async function handleAssess(c: Context<HonoEnv>): Promise<Response> {
  const user = c.get('user')
  const contentType = c.req.header('content-type') ?? ''

  if (contentType.includes('application/json')) {
    const body = await c.req.json()

    // Grain source flow
    if (body.sourceType === 'grain') {
      const { grainRecordingId, model, candidateName, debug } =
        validateGrainAssess(body)

      const grainToken = await getGrainToken(user.id)
      if (!grainToken) {
        return c.json(
          { error: 'Grain is not configured. Add an API token in Settings.' },
          400,
        )
      }

      console.log(
        `[assess] model=${model} source=grain recordingId=${grainRecordingId} debug=${debug}`,
      )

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
          { error: `Failed to fetch Grain transcript: ${transcriptRes.status}` },
          502,
        )
      }
      const transcript = await transcriptRes.text()

      if (!transcript.trim()) {
        return c.json({ error: 'Grain recording has no transcript content' }, 400)
      }

      const recordingName = `grain-${grainRecordingId}`
      const assessmentId = crypto.randomUUID()
      await insertAssessment({
        id: assessmentId,
        userId: user.id,
        candidateName,
        provider: 'openrouter',
        model,
        recordingFileName: recordingName,
        hasTranscript: true,
        sourceType: 'grain',
      })

      return streamSSE(c, async (stream) => {
        const log = (msg: string) =>
          debug ? dbg(stream, msg) : Promise.resolve()
        await runGrainAssessment({
          assessmentId,
          userId: user.id,
          model,
          candidateName,
          transcript,
          grainRecordingId,
          grainToken,
          sourceType: 'grain',
          debug,
          stream,
          log,
        })
      })
    }

    // R2 upload flow
    const {
      objectKey,
      originalFileName,
      transcript,
      model,
      candidateName,
      debug,
    } = validateAssessR2Form(body)

    // Verify the upload was issued to this user and has not been consumed yet
    const intent = await consumeUploadIntent(objectKey, user.id)
    if (!intent) {
      return c.json(
        { error: 'Invalid or expired upload — request a new upload URL' },
        403,
      )
    }
    const fileContentType = intent.contentType

    console.log(
      `[assess] model=${model} source=r2 key=${objectKey} debug=${debug}`,
    )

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
        stream,
        log,
      })
    })
  }

  // Legacy multipart upload flow
  const formData = await c.req.formData()
  const { file, transcript, model, candidateName, debug } =
    validateAssessForm(formData)

  console.log(
    `[assess] model=${model} file=${file.name} (${formatBytes(file.size)}) debug=${debug} (legacy multipart)`,
  )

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
    const log = (msg: string) =>
      debug ? dbg(stream, msg) : Promise.resolve()
    await runMultipartAssessment({
      assessmentId,
      userId: user.id,
      model,
      candidateName,
      transcript,
      file,
      debug,
      stream,
      log,
    })
  })
}
