import { Hono } from 'hono'
import {
  listAssessments,
  getAssessment,
  deleteAssessment,
} from '../db/repository'

const app = new Hono()

/** GET /assessments — paginated list with optional filters */
app.get('/assessments', async (c) => {
  const limit = Math.min(Number(c.req.query('limit')) || 50, 100)
  const offset = Math.max(Number(c.req.query('offset')) || 0, 0)
  const status = c.req.query('status') || undefined
  const candidateName = c.req.query('candidateName') || undefined

  const result = await listAssessments({ limit, offset, status, candidateName })
  return c.json(result)
})

/** GET /assessments/:id — single assessment */
app.get('/assessments/:id', async (c) => {
  const assessment = await getAssessment(c.req.param('id'))
  if (!assessment) return c.json({ error: 'Assessment not found' }, 404)
  return c.json(assessment)
})

/** DELETE /assessments/:id — delete assessment */
app.delete('/assessments/:id', async (c) => {
  const deleted = await deleteAssessment(c.req.param('id'))
  if (!deleted) return c.json({ error: 'Assessment not found' }, 404)
  return c.json({ ok: true })
})

export default app
