import type { Context } from 'hono'
import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { runExternalAssessment } from '../../services/external-assessment'

const ProcessPayloadSchema = z.object({
  jobId: z.string().min(1),
  objectKey: z.string().min(1),
  contentType: z.string().min(1),
  transcript: z.string(),
  model: z.string().min(1),
  pipeline: z.enum(['single', 'dual']),
})

/**
 * Cloud-Tasks-triggered — does the actual ffmpeg+LLM work within this
 * request's own lifecycle, so Cloud Run guarantees CPU for it (unlike the
 * "direct" mode in services/external-queue.ts, which fires this same work
 * from inside POST /assessments' handler after its response has already
 * been sent).
 */
export async function handleInternalProcess(c: Context): Promise<Response> {
  const body = await c.req.json()
  const result = ProcessPayloadSchema.safeParse(body)
  if (!result.success) {
    const msg = result.error.issues[0]?.message ?? 'Invalid payload'
    throw new HTTPException(400, { message: msg })
  }

  await runExternalAssessment(result.data)
  return c.json({ ok: true })
}
