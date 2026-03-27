import type { Context } from 'hono'
import type { HonoEnv } from '../types/index'

export function handleGetMe(c: Context<HonoEnv>): Response {
  return c.json(c.get('user'))
}
