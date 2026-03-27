import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import { handleGetModels } from '../handlers/models'

const app = new Hono<HonoEnv>()

app.get('/models', handleGetModels)

export default app
