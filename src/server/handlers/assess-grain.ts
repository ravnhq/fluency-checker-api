import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { validateGrainAssess } from '../lib/validation'
import { insertAssessment } from '../db/repository'
import { dbg } from '../lib/sse'
import {
  getGrainToken,
  GRAIN_API_BASE,
  GRAIN_API_VERSION,
} from '../services/grain'
import { runGrainAssessment } from '../services/assessment'
import type { HonoEnv } from '../types/index'

export async function handleAssessGrain(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const body = await c.req.json()

  const { grainRecordingId, model, candidateName, debug, pipeline } =
    validateGrainAssess(body)

  const grainToken = await getGrainToken(user.id)
  if (!grainToken) {
    return c.json(
      { error: 'Grain is not configured. Add an API token in Settings.' },
      400,
    )
  }

  const assessmentId = crypto.randomUUID()
  console.log(
    `[assess/grain] id=${assessmentId} userId=${user.id} model=${model} recordingId=${grainRecordingId} debug=${debug}`,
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
    const log = async (msg: string) => {
      console.log(`[assess/grain:${assessmentId}] ${msg}`)
      if (debug) await dbg(stream, msg)
    }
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
      pipeline,
      stream,
      log,
    })
  })
}
