import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { logger } from 'hono/logger'
import fs from 'node:fs'
import path from 'node:path'
import { env, validateEnv } from './config/env'
import type { HonoEnv } from './types/index'
import { requireSession } from './middleware/session'
import { errorHandler } from './middleware/errorHandler'
import authRoute from './routes/auth'
import meRoute from './routes/me'
import assessRoute from './routes/assess'
import assessmentsRoute from './routes/assessments'
import settingsRoute from './routes/settings'
import grainRoute from './routes/grain'
import modelsRoute from './routes/models'
import uploadRoute from './routes/upload'
import externalRoute from './routes/external/index'
import internalRoute from './routes/internal'

const app = new Hono<HonoEnv>()

app.use('/api/*', logger())
app.use('/api/*', cors({ origin: env.CORS_ORIGIN, credentials: true }))
app.use('/api/*', bodyLimit({ maxSize: 5 * 1024 * 1024 })) // 5 MB — large files go direct to R2

// Public endpoints — registered before the session guard
app.get('/api/health', (c) => c.json({ ok: true }))
app.route('/api/auth', authRoute)

// Session guard for all /api/* except /api/auth/* and /api/v1/external/* —
// the latter is a separate trust boundary, guarded by requireServiceToken
// inside externalRoute instead of a browser cookie session.
app.use('/api/*', async (c, next) => {
  if (c.req.path.startsWith('/api/auth/')) return next()
  if (c.req.path.startsWith('/api/v1/external/')) return next()
  return requireSession(c, next)
})

app.route('/api', meRoute)
app.route('/api', assessRoute)
app.route('/api', assessmentsRoute)
app.route('/api', settingsRoute)
app.route('/api', grainRoute)
app.route('/api', modelsRoute)
app.route('/api', uploadRoute)
app.route('/api/v1/external', externalRoute)

// Outside /api/* entirely — a different trust boundary again (Cloud Tasks
// OIDC, not a browser session or the external service token), and not
// under /api/* so neither of the guards above ever touch it.
app.route('/internal', internalRoute)

// In production, serve the built frontend — but the backend-only image
// (Dockerfile's `runner-backend` target, used for the GCP/external API
// deployment) never has a dist/ to serve, so skip this entirely rather than
// crash on a missing dist/index.html the first time a non-API GET arrives.
const isProduction = process.env.NODE_ENV === 'production'
const hasBuiltFrontend = fs.existsSync(path.resolve('dist', 'index.html'))
if (isProduction && hasBuiltFrontend) {
  app.use('/*', serveStatic({ root: './dist', index: 'index.html' }))
  // SPA fallback: any non-API GET that didn't match a static file
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api')) return c.notFound()
    const html = fs.readFileSync(path.resolve('dist', 'index.html'), 'utf-8')
    return c.html(html)
  })
}

app.onError(errorHandler)

validateEnv()

const port = Number(env.PORT)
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
