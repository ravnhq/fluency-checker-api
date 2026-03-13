import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { PROVIDERS, type Provider } from '../../src/lib/model-config'

const MAX_FILE_SIZE = 200 * 1024 * 1024 // 200 MB

const providerKeys = Object.keys(PROVIDERS) as [Provider, ...Provider[]]

const AssessFormSchema = z
  .object({
    file: z
      .instanceof(File)
      .refine(
        (f) => f.type.startsWith('audio/') || f.type.startsWith('video/'),
        {
          message: 'File must be an audio or video file',
        },
      )
      .refine((f) => f.size <= MAX_FILE_SIZE, {
        message: `File size must be under ${MAX_FILE_SIZE / 1024 / 1024}MB`,
      }),
    transcript: z.string().trim().min(1, 'No transcript provided'),
    provider: z.enum(providerKeys),
    model: z.string().min(1),
    candidateName: z.string().default(''),
    debug: z.boolean().default(false),
  })
  .refine(
    (data) => PROVIDERS[data.provider].models.some((m) => m.id === data.model),
    { message: 'Unknown model for the selected provider' },
  )

export type AssessFormData = z.infer<typeof AssessFormSchema>

export function validateAssessForm(formData: FormData): AssessFormData {
  const raw = {
    file: formData.get('file'),
    transcript: formData.get('transcript') ?? '',
    provider: formData.get('provider') ?? 'openai',
    model: formData.get('model') ?? 'gpt-4o',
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

// ── Grain source validation ───────────────────────────────────────────

const GrainAssessSchema = z
  .object({
    sourceType: z.literal('grain'),
    grainRecordingId: z.string().min(1, 'Grain recording ID is required'),
    provider: z.enum(providerKeys),
    model: z.string().min(1),
    candidateName: z.string().default(''),
    debug: z.boolean().default(false),
  })
  .refine(
    (data) => PROVIDERS[data.provider].models.some((m) => m.id === data.model),
    { message: 'Unknown model for the selected provider' },
  )

export type GrainAssessData = z.infer<typeof GrainAssessSchema>

export function validateGrainAssess(body: unknown): GrainAssessData {
  const result = GrainAssessSchema.safeParse(body)
  if (!result.success) {
    const firstError = result.error.issues[0]?.message ?? 'Invalid request data'
    throw new HTTPException(400, { message: firstError })
  }
  return result.data
}
