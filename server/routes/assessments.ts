import { Hono } from 'hono'
import {
  listAssessments,
  getAssessment,
  deleteAssessment,
} from '../db/repository'
import type { HonoEnv } from '../lib/types'

const app = new Hono<HonoEnv>()

/** GET /assessments — paginated list with optional filters */
app.get('/assessments', async (c) => {
  const user = c.get('user')
  const limit = Math.min(Number(c.req.query('limit')) || 50, 100)
  const offset = Math.max(Number(c.req.query('offset')) || 0, 0)
  const status = c.req.query('status') || undefined
  const candidateName = c.req.query('candidateName') || undefined

  const result = await listAssessments(
    { limit, offset, status, candidateName },
    user.id,
  )
  return c.json(result)
})

/** GET /assessments/:id — single assessment */
app.get('/assessments/:id', async (c) => {
  const user = c.get('user')
  const assessment = await getAssessment(c.req.param('id'), user.id)
  if (!assessment) return c.json({ error: 'Assessment not found' }, 404)
  return c.json(assessment)
})

/** DELETE /assessments/:id — delete assessment */
app.delete('/assessments/:id', async (c) => {
  const user = c.get('user')
  const deleted = await deleteAssessment(c.req.param('id'), user.id)
  if (!deleted) return c.json({ error: 'Assessment not found' }, 404)
  return c.json({ ok: true })
})

export default app
