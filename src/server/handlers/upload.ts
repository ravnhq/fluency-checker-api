import type { Context } from 'hono'
import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { createUploadUrl } from '../services/r2'
import { createUploadIntent } from '../db/repository'
import type { HonoEnv } from '../types/index'

const MAX_FILE_SIZE = 200 * 1024 * 1024 // 200 MB
const EXPIRY_SECONDS = 900 // 15 minutes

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

/** Strip dangerous characters and length-limit a user-supplied file name. */
export function sanitizeFileName(raw: string): string {
  const lastDot = raw.lastIndexOf('.')
  const lastSlash = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'))
  // Only treat as an extension if the dot comes after the last path separator
  const dotIsExtension = lastDot > lastSlash && lastDot > 0

  const rawBase = dotIsExtension ? raw.slice(0, lastDot) : raw
  const rawExt = dotIsExtension ? raw.slice(lastDot + 1) : ''

  const ext = rawExt
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 10)
  // Dots are intentionally excluded from the base allowlist to prevent path traversal
  const base = rawBase.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'file'

  return ext ? `${base}.${ext}` : base
}

export async function handleGetUploadUrl(
  c: Context<HonoEnv>,
): Promise<Response> {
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

  const user = c.get('user')
  const { fileName, contentType, fileSize } = result.data
  const safeFileName = sanitizeFileName(fileName)
  const objectKey = `recordings/${user.id}/${crypto.randomUUID()}/${safeFileName}`

  const expiresAt = new Date(Date.now() + EXPIRY_SECONDS * 1000).toISOString()
  const uploadUrl = await createUploadUrl(
    objectKey,
    contentType,
    EXPIRY_SECONDS,
  )

  await createUploadIntent({
    id: crypto.randomUUID(),
    userId: user.id,
    objectKey,
    contentType,
    fileSize,
    expiresAt,
  })

  return c.json({ uploadUrl, objectKey })
}
