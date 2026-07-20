import { Hono } from 'hono'
import {
  handleExternalAssessCreate,
  handleExternalAssessGet,
} from '../../handlers/external/assessments'

const app = new Hono()

app.post('/assessments', handleExternalAssessCreate)
app.get('/assessments/:id', handleExternalAssessGet)

export default app
