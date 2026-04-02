import type { Context } from 'hono'
import { fetchModels } from '../services/models'
import type { HonoEnv } from '../types/index'

export async function handleGetModels(c: Context<HonoEnv>): Promise<Response> {
  const models = await fetchModels()
  c.header(
    'Cache-Control',
    'public, max-age=3600, stale-while-revalidate=86400',
  )
  return c.json({ models })
}
