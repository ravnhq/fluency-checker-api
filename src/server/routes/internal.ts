import { Hono } from 'hono'
import { requireCloudTasksAuth } from '../middleware/cloudTasksAuth'
import { handleInternalProcess } from '../handlers/internal/process'

const app = new Hono()

app.use('/process/:id', requireCloudTasksAuth)
app.post('/process/:id', handleInternalProcess)

export default app
