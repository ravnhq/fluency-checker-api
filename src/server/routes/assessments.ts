import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import {
  handleListAssessments,
  handleGetAssessment,
  handleDeleteAssessment,
} from '../handlers/assessments'

const app = new Hono<HonoEnv>()

app.get('/assessments', handleListAssessments)
app.get('/assessments/:id', handleGetAssessment)
app.delete('/assessments/:id', handleDeleteAssessment)

export default app
