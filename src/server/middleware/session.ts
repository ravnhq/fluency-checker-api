import type { Context, Next } from 'hono'
import { getCookie, deleteCookie } from 'hono/cookie'
import { eq, and, gt } from 'drizzle-orm'
import { db } from '../db/index'
import { sessions, users } from '../db/schema'
import type { HonoEnv } from '../types/index'

export async function requireSession(
  c: Context<HonoEnv>,
  next: Next,
): Promise<Response | void> {
  const token = getCookie(c, 'fluency_session')

  if (!token) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const now = new Date().toISOString()
  const rows = await db
    .select({
      sessionId: sessions.id,
      userId: users.id,
      email: users.email,
      name: users.name,
      avatarUrl: users.avatarUrl,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, token), gt(sessions.expiresAt, now)))

  if (rows.length === 0) {
    deleteCookie(c, 'fluency_session', { path: '/' })
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const row = rows[0]

  c.set('user', {
    id: row.userId,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatarUrl,
  })

  return next()
}
