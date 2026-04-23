import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { ALLOWED_PREFIXES } from '../services/models'

const modelSchema = z
  .string()
  .min(1)
  .refine((m) => ALLOWED_PREFIXES.some((p) => m.startsWith(p)), {
    message: 'Model is not supported',
  })

const MAX_FILE_SIZE = 200 * 1024 * 1024 // 200 MB

const AssessFormSchema = z.object({
  file: z
    .instanceof(File)
    .refine((f) => f.type.startsWith('audio/') || f.type.startsWith('video/'), {
      message: 'File must be an audio or video file',
    })
    .refine((f) => f.size <= MAX_FILE_SIZE, {
      message: `File size must be under ${MAX_FILE_SIZE / 1024 / 1024}MB`,
    }),
  transcript: z.string().trim().min(1, 'No transcript provided'),
  model: modelSchema,
  candidateName: z.string().default(''),
  debug: z.boolean().default(false),
})

export type AssessFormData = z.infer<typeof AssessFormSchema>

export function validateAssessForm(formData: FormData): AssessFormData {
  const raw = {
    file: formData.get('file'),
    transcript: formData.get('transcript') ?? '',
    model: formData.get('model') ?? '',
    candidateName: formData.get('candidateName') ?? '',
    debug: formData.get('debug') === 'true',
  }

  const result = AssessFormSchema.safeParse(raw)
  if (!result.success) {
    const firstError = result.error.issues[0]?.message ?? 'Invalid form data'
    throw new HTTPException(400, { message: firstError })
  }
  return result.data
}

// ── R2-based upload validation ────────────────────────────────────────

const AssessR2FormSchema = z.object({
  objectKey: z.string().min(1),
  originalFileName: z.string().min(1),
  // contentType is now server-authoritative (taken from the upload intent)
  contentType: z.string().optional(),
  transcript: z.string().trim().min(1, 'No transcript provided'),
  model: modelSchema,
  candidateName: z.string().default(''),
  debug: z.boolean().default(false),
  pipeline: z.enum(['single', 'dual']).default('dual'),
})

export type AssessR2FormData = z.infer<typeof AssessR2FormSchema>

export function validateAssessR2Form(body: unknown): AssessR2FormData {
  const result = AssessR2FormSchema.safeParse(body)
  if (!result.success) {
    const firstError = result.error.issues[0]?.message ?? 'Invalid request data'
    throw new HTTPException(400, { message: firstError })
  }
  return result.data
}

// ── Grain source validation ───────────────────────────────────────────

const GrainAssessSchema = z.object({
  grainRecordingId: z.string().min(1, 'Grain recording ID is required'),
  model: modelSchema,
  candidateName: z.string().default(''),
  debug: z.boolean().default(false),
  pipeline: z.enum(['single', 'dual']).default('dual'),
})

export type GrainAssessData = z.infer<typeof GrainAssessSchema>

export function validateGrainAssess(body: unknown): GrainAssessData {
  const result = GrainAssessSchema.safeParse(body)
  if (!result.success) {
    const firstError = result.error.issues[0]?.message ?? 'Invalid request data'
    throw new HTTPException(400, { message: firstError })
  }
  return result.data
}
