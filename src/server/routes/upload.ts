import { Hono } from 'hono'
import type { Context } from 'hono'
import { rateLimiter } from 'hono-rate-limiter'
import type { HonoEnv } from '../types/index'
import { handleGetUploadUrl } from '../handlers/upload'

const app = new Hono<HonoEnv>()

app.use(
  '/upload-url',
  rateLimiter({
    windowMs: 60_000, // 1-minute window
    limit: 10, // 10 presigned URLs per user per minute
    keyGenerator: (c: Context<HonoEnv>) => c.get('user').id,
    message: 'Too many upload requests — try again in a minute',
  }),
)

app.get('/upload-url', handleGetUploadUrl)

export default app
