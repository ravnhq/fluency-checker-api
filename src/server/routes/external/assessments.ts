import { Hono } from 'hono'
import { rateLimiter } from 'hono-rate-limiter'
import {
  handleExternalAssessCreate,
  handleExternalAssessGet,
} from '../../handlers/external/assessments'

const app = new Hono()

// Keyed by a constant — see upload.ts for why (one trusted caller, no
// caller-identity concept on this tree). Creating an assessment triggers a
// real OpenRouter call, so this is the tightest limit on the external tree;
// polling for status is just a DB read, so it's bounded much more loosely.
app.use(
  '/assessments',
  rateLimiter({
    windowMs: 60_000,
    limit: 20,
    keyGenerator: () => 'external',
    message: 'Too many assessment requests — try again in a minute',
  }),
)

app.use(
  '/assessments/:id',
  rateLimiter({
    windowMs: 60_000,
    limit: 120,
    keyGenerator: () => 'external',
    message: 'Too many status checks — try again in a minute',
  }),
)

app.post('/assessments', handleExternalAssessCreate)
app.get('/assessments/:id', handleExternalAssessGet)

export default app
