import { Hono } from 'hono'
import { rateLimiter } from 'hono-rate-limiter'
import { handleExternalUploadUrl } from '../../handlers/external/upload'

const app = new Hono()

// Keyed by a constant, not a per-caller id like the interactive product's
// upload-url limiter — the external tree has exactly one trusted caller
// (English Coordinator), so a single bucket for the whole tree is equivalent
// to a per-caller one here, without inventing a caller-identity concept the
// service-token middleware deliberately doesn't set (see serviceToken.ts).
app.use(
  '/upload-url',
  rateLimiter({
    windowMs: 60_000, // 1-minute window
    limit: 30, // presigning is cheap, but still bounded
    keyGenerator: () => 'external',
    message: 'Too many upload requests — try again in a minute',
  }),
)

app.get('/upload-url', handleExternalUploadUrl)

export default app
