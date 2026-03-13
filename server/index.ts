import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import assessRoute from './routes/assess'

const app = new Hono()

const CORS_ORIGIN = process.env.CORS_ORIGIN ?? 'http://localhost:8081'
app.use('/api/*', cors({ origin: CORS_ORIGIN }))
app.use('/api/*', bodyLimit({ maxSize: 250 * 1024 * 1024 })) // 250 MB

app.route('/api', assessRoute)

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
