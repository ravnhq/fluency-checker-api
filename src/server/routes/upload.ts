import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import { handleGetUploadUrl } from '../handlers/upload'

const app = new Hono<HonoEnv>()

app.get('/upload-url', handleGetUploadUrl)

export default app
