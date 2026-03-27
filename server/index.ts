import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { logger } from 'hono/logger'
import { HTTPException } from 'hono/http-exception'
import type { HonoEnv } from './lib/types'
import { requireSession } from './lib/session'
import authRoute from './routes/auth'
import meRoute from './routes/me'
import assessRoute from './routes/assess'
import assessmentsRoute from './routes/assessments'
import settingsRoute from './routes/settings'
import grainRoute from './routes/grain'
import modelsRoute from './routes/models'
import uploadRoute from './routes/upload'

const app = new Hono<HonoEnv>()

const CORS_ORIGIN = process.env.CORS_ORIGIN ?? 'http://localhost:8081'
app.use('/api/*', logger())
app.use('/api/*', cors({ origin: CORS_ORIGIN, credentials: true }))
app.use('/api/*', bodyLimit({ maxSize: 5 * 1024 * 1024 })) // 5 MB — large files go direct to R2

// Public endpoints — registered before the session guard
app.get('/api/health', (c) => c.json({ ok: true }))
app.route('/api/auth', authRoute)

// Session guard for all /api/* except /api/auth/*
app.use('/api/*', async (c, next) => {
  if (c.req.path.startsWith('/api/auth/')) return next()
  return requireSession(c, next)
})

app.route('/api', meRoute)
app.route('/api', assessRoute)
app.route('/api', assessmentsRoute)
app.route('/api', settingsRoute)
app.route('/api', grainRoute)
app.route('/api', modelsRoute)
app.route('/api', uploadRoute)

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status)
  }
  console.error('[unhandled]', err)
  return c.json({ error: 'Internal server error' }, 500)
})

const port = 8082
const server = serve({ fetch: app.fetch, port }, () => {
  console.log(`API server running at http://localhost:${port}`)
})

function shutdown() {
  console.log('\nShutting down…')
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5_000)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
