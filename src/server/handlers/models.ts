import type { Context } from 'hono'
import { fetchModels } from '../services/models'
import type { HonoEnv } from '../types/index'

export async function handleGetModels(c: Context<HonoEnv>): Promise<Response> {
  const models = await fetchModels()
  return c.json({ models })
}
