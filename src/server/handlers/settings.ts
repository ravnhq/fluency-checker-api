import type { Context } from 'hono'
import { getSettings, setSetting } from '../db/repository'
import type { HonoEnv } from '../types/index'

const GRAIN_KEYS = [
  'grain_enabled',
  'grain_api_token',
  'grain_last_verified',
] as const

export async function handleGetSettings(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const values = await getSettings([...GRAIN_KEYS], user.id)
  return c.json(values)
}

export async function handlePutSettings(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const body = await c.req.json<Record<string, string | null>>()

  for (const [key, value] of Object.entries(body)) {
    if (value === null) continue
    await setSetting(key, value, user.id)
  }

  const values = await getSettings([...GRAIN_KEYS], user.id)
  return c.json(values)
}

export async function handleVerifyGrain(
  c: Context<HonoEnv>,
): Promise<Response> {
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
}
