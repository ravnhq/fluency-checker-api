import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import { handleAssessR2 } from '../handlers/assess-r2'
import { handleAssessGrain } from '../handlers/assess-grain'
import { handleAssessMultipart } from '../handlers/assess-multipart'

const app = new Hono<HonoEnv>()

app.post('/assess/r2', handleAssessR2)
app.post('/assess/grain', handleAssessGrain)
app.post('/assess/multipart', handleAssessMultipart)

export default app
