import { z } from 'zod/v4'
import { HTTPException } from 'hono/http-exception'
import { PROVIDERS, type Provider } from '../../src/lib/model-config'

const providerKeys = Object.keys(PROVIDERS) as [Provider, ...Provider[]]

const AssessFormSchema = z
  .object({
    file: z.instanceof(File),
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
