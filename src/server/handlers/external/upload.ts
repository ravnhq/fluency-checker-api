import type { Context } from 'hono'
import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { createUploadUrl } from '../../services/gcs'
import { createExternalUploadIntent } from '../../db/external-repository'
import { sanitizeFileName } from '../../lib/filename'

const MAX_FILE_SIZE = 200 * 1024 * 1024 // 200 MB
const EXPIRY_SECONDS = 900 // 15 minutes

const ExternalUploadUrlSchema = z.object({
  fileName: z.string().min(1),
  contentType: z
    .string()
    .refine((t) => t.startsWith('audio/') || t.startsWith('video/'), {
      message: 'contentType must be audio/* or video/*',
    }),
  fileSize: z.coerce
    .number()
    .int()
    .positive()
    .max(MAX_FILE_SIZE, {
      message: `File size must be under ${MAX_FILE_SIZE / 1024 / 1024}MB`,
    }),
  externalReferenceId: z.string().optional(),
})

export async function handleExternalUploadUrl(c: Context): Promise<Response> {
  const raw = {
    fileName: c.req.query('fileName') ?? '',
    contentType: c.req.query('contentType') ?? '',
    fileSize: c.req.query('fileSize') ?? '',
    externalReferenceId: c.req.query('externalReferenceId') ?? undefined,
  }

  const result = ExternalUploadUrlSchema.safeParse(raw)
  if (!result.success) {
    const msg = result.error.issues[0]?.message ?? 'Invalid parameters'
    throw new HTTPException(400, { message: msg })
  }

  const { fileName, contentType, fileSize, externalReferenceId } = result.data
  const safeFileName = sanitizeFileName(fileName)
  const objectKey = `recordings/external/${crypto.randomUUID()}/${safeFileName}`

  const expiresAt = new Date(Date.now() + EXPIRY_SECONDS * 1000).toISOString()
  const uploadUrl = await createUploadUrl(
    objectKey,
    contentType,
    EXPIRY_SECONDS,
  )

  await createExternalUploadIntent({
    id: crypto.randomUUID(),
    objectKey,
    contentType,
    fileSize,
    externalReferenceId: externalReferenceId ?? null,
    expiresAt,
  })

  return c.json({ uploadUrl, objectKey, expiresAt })
}
