import { Hono } from 'hono'
import type { HonoEnv } from '../lib/types'

const app = new Hono<HonoEnv>()

/** GET /me — returns current authenticated user */
app.get('/me', (c) => {
  const user = c.get('user')
  return c.json(user)
})

export default app
