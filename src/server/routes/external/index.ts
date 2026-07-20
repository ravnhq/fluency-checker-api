import { Hono } from 'hono'
import { requireServiceToken } from '../../middleware/serviceToken'
import uploadRoute from './upload'
import assessmentsRoute from './assessments'

const app = new Hono()

// Public — registered before the service-token guard, mirroring how
// /api/health sits above requireSession in the main app (src/server/index.ts).
app.get('/health', (c) => c.json({ ok: true }))

app.use('/*', requireServiceToken)

app.route('/', uploadRoute)
app.route('/', assessmentsRoute)

export default app
