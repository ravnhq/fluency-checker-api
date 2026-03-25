import { Hono } from 'hono'
import type { HonoEnv } from '../lib/types'
import type { ModelInfo } from '../../src/lib/model-config'

const app = new Hono<HonoEnv>()

// Only models that accept audio input — required for pronunciation/fluency assessment
const ALLOWED_PREFIXES = [
  // Google Gemini — native audio support, flash tiers are very cheap
  'google/gemini-2.0-flash',
  'google/gemini-2.5-flash',
  'google/gemini-2.5-pro',
  // OpenAI — audio-capable models
  'openai/gpt-4o-audio',
  'openai/gpt-audio',
]

let cache: { models: ModelInfo[]; fetchedAt: number } | null = null
const CACHE_TTL = 60 * 60 * 1000 // 1 hour

async function fetchModels(): Promise<ModelInfo[]> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL) {
    return cache.models
  }

  const res = await fetch('https://openrouter.ai/api/v1/models', {
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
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
}

app.get('/models', async (c) => {
  const models = await fetchModels()
  return c.json({ models })
})

export default app
