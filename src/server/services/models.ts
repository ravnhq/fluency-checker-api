import type { ModelInfo } from '../../frontend/lib/model-config'
import { env } from '../config/env'

// Only models that accept audio input — required for pronunciation/fluency assessment
export const ALLOWED_PREFIXES = [
  // Google Gemini — native audio support, flash tiers are very cheap
  'google/gemini-2.0-flash',
  'google/gemini-2.5-flash',
  'google/gemini-2.5-pro',
  'google/gemini-3',
  // OpenAI — audio-capable models
  'openai/gpt-4o-audio',
  'openai/gpt-audio',
]

let cache: { models: ModelInfo[]; fetchedAt: number } | null = null
const CACHE_TTL = 60 * 60 * 1000 // 1 hour

export async function fetchModels(): Promise<ModelInfo[]> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL) {
    return cache.models
  }

  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
      },
    })

    if (!res.ok) {
      throw new Error(`OpenRouter API error: ${res.status}`)
    }

    const data = (await res.json()) as {
      data: { id: string; name: string }[]
    }

    const models: ModelInfo[] = data.data
      .filter(
        (m) =>
          ALLOWED_PREFIXES.some((prefix) => m.id.startsWith(prefix)) &&
          !m.id.includes(':') &&
          !m.id.includes('-image'),
      )
      .map((m) => ({ id: m.id, name: m.name }))
      .sort((a, b) => a.id.localeCompare(b.id))

    cache = { models, fetchedAt: Date.now() }
    return models
  } catch (err) {
    // On refresh failure, return stale cache rather than surfacing an error
    if (cache) {
      console.warn(
        '[models] OpenRouter fetch failed, serving stale cache:',
        err,
      )
      return cache.models
    }
    throw err
  }
}
