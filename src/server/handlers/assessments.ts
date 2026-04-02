import type { Context } from 'hono'
import {
  listAssessments,
  getAssessment,
  deleteAssessment,
} from '../db/repository'
import type { HonoEnv } from '../types/index'

export async function handleListAssessments(
  c: Context<HonoEnv>,
): Promise<Response> {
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
}

export async function handleGetAssessment(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const id = c.req.param('id') ?? ''
  const assessment = await getAssessment(id, user.id)
  if (!assessment) return c.json({ error: 'Assessment not found' }, 404)
  return c.json(assessment)
}

export async function handleDeleteAssessment(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const id = c.req.param('id') ?? ''
  const deleted = await deleteAssessment(id, user.id)
  if (!deleted) return c.json({ error: 'Assessment not found' }, 404)
  return c.json({ ok: true })
}
