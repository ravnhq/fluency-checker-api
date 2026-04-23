import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { formatBytes } from '../../frontend/lib/format'
import { validateAssessForm } from '../lib/validation'
import { insertAssessment } from '../db/repository'
import { dbg } from '../lib/sse'
import { runMultipartAssessment } from '../services/assessment'
import type { HonoEnv } from '../types/index'

export async function handleAssessMultipart(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const formData = await c.req.formData()

  const { file, transcript, model, candidateName, debug } =
    validateAssessForm(formData)

  const assessmentId = crypto.randomUUID()
  console.log(
    `[assess/multipart] id=${assessmentId} userId=${user.id} model=${model} file=${file.name} (${formatBytes(file.size)}) debug=${debug}`,
  )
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
    const log = async (msg: string) => {
      console.log(`[assess/multipart:${assessmentId}] ${msg}`)
      if (debug) await dbg(stream, msg)
    }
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
