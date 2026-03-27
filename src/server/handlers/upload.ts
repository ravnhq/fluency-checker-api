import type { Context } from 'hono'
import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { createUploadUrl } from '../services/r2'
import type { HonoEnv } from '../types/index'

const MAX_FILE_SIZE = 200 * 1024 * 1024 // 200 MB

const UploadUrlSchema = z.object({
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
})

export async function handleGetUploadUrl(c: Context<HonoEnv>): Promise<Response> {
  const raw = {
    fileName: c.req.query('fileName') ?? '',
    contentType: c.req.query('contentType') ?? '',
    fileSize: c.req.query('fileSize') ?? '',
  }

  const result = UploadUrlSchema.safeParse(raw)
  if (!result.success) {
    const msg = result.error.issues[0]?.message ?? 'Invalid parameters'
    throw new HTTPException(400, { message: msg })
  }

  const { fileName, contentType } = result.data
  const objectKey = `recordings/${crypto.randomUUID()}/${fileName}`
  const uploadUrl = await createUploadUrl(objectKey, contentType)

  return c.json({ uploadUrl, objectKey })
}
