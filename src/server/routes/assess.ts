import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import { handleAssess } from '../handlers/assess'

const app = new Hono<HonoEnv>()

app.post('/assess', handleAssess)

export default app
