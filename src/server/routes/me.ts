import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import { handleGetMe } from '../handlers/me'

const app = new Hono<HonoEnv>()

app.get('/me', handleGetMe)

export default app
