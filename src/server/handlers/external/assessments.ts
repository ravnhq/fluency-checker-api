import type { Context } from 'hono'
import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { ALLOWED_PREFIXES } from '../../services/models'
import {
  consumeExternalUploadIntent,
  insertExternalAssessment,
  getExternalAssessment,
} from '../../db/external-repository'
import { enqueueExternalProcessing } from '../../services/external-queue'

const modelSchema = z
  .string()
  .min(1)
  .refine((m) => ALLOWED_PREFIXES.some((p) => m.startsWith(p)), {
    message: 'Model is not supported',
  })

const CreateExternalAssessmentSchema = z.object({
  objectKey: z.string().min(1),
  originalFileName: z.string().min(1),
  transcript: z.string().default(''),
  model: modelSchema,
  pipeline: z.enum(['single', 'dual']).default('dual'),
  externalReferenceId: z.string().optional(),
})

export async function handleExternalAssessCreate(
  c: Context,
): Promise<Response> {
  const body = await c.req.json()
  const result = CreateExternalAssessmentSchema.safeParse(body)
  if (!result.success) {
    const msg = result.error.issues[0]?.message ?? 'Invalid request data'
    throw new HTTPException(400, { message: msg })
  }

  const {
    objectKey,
    originalFileName,
    transcript,
    model,
    pipeline,
    externalReferenceId,
  } = result.data

  const intent = await consumeExternalUploadIntent(objectKey)
  if (!intent) {
    return c.json(
      { error: 'Invalid or expired upload — request a new upload URL' },
      403,
    )
  }

  const jobId = crypto.randomUUID()
  await insertExternalAssessment({
    id: jobId,
    externalReferenceId: externalReferenceId ?? null,
    model,
    pipeline,
    recordingFileName: originalFileName,
    hasTranscript: !!transcript,
    objectKey,
  })

  enqueueExternalProcessing({
    jobId,
    objectKey,
    contentType: intent.contentType,
    transcript,
    model,
    pipeline,
  })

  return c.json({ jobId, status: 'queued' }, 202)
}

export async function handleExternalAssessGet(c: Context): Promise<Response> {
  const id = c.req.param('id') ?? ''
  const row = await getExternalAssessment(id)
  if (!row) return c.json({ error: 'Assessment not found' }, 404)

  return c.json({
    jobId: row.id,
    status: row.status,
    result: row.resultJson ? JSON.parse(row.resultJson) : null,
    error: row.error ?? undefined,
  })
}
