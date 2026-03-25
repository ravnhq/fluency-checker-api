import { Hono } from 'hono'
import { getSettings, setSetting } from '../db/repository'
import type { HonoEnv } from '../lib/types'

const GRAIN_KEYS = [
  'grain_enabled',
  'grain_api_token',
  'grain_last_verified',
] as const

const app = new Hono<HonoEnv>()

/** GET /settings — returns Grain integration settings */
app.get('/settings', async (c) => {
  const user = c.get('user')
  const values = await getSettings([...GRAIN_KEYS], user.id)
  return c.json(values)
})

/** PUT /settings — upsert settings key/value pairs */
app.put('/settings', async (c) => {
  const user = c.get('user')
  const body = await c.req.json<Record<string, string | null>>()

  for (const [key, value] of Object.entries(body)) {
    if (value === null) continue
    await setSetting(key, value, user.id)
  }

  const values = await getSettings([...GRAIN_KEYS], user.id)
  return c.json(values)
})

/** POST /settings/verify-grain — test Grain API token */
app.post('/settings/verify-grain', async (c) => {
  const user = c.get('user')
  const { token } = await c.req.json<{ token: string }>()

  if (!token) {
    return c.json({ valid: false, error: 'Token is required' }, 400)
  }

  try {
    const res = await fetch('https://api.grain.com/_/public-api/me', {
      headers: {
        Authorization: `Bearer ${token}`,
        'Public-Api-Version': '2025-10-31',
      },
    })

    if (res.ok) {
      await setSetting('grain_last_verified', new Date().toISOString(), user.id)
      return c.json({ valid: true })
    }

    const text = await res.text().catch(() => '')
    return c.json({
      valid: false,
      error: `Grain API returned ${res.status}${text ? `: ${text}` : ''}`,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return c.json({ valid: false, error: message })
  }
})

export default app
