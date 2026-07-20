import type { Context, Next } from 'hono'
import { jwtVerify } from 'jose'
import { getExternalJwtSecrets } from '../config/external-env'

const CLOCK_TOLERANCE_SECONDS = 60

/**
 * Guards the external (English Coordinator-facing) route tree only — never
 * folded into requireSession, which guards a completely different trust
 * boundary (browser cookie session vs. a service-to-service caller).
 *
 * English Coordinator's backend self-issues a short-lived HS256 JWT signed
 * with a secret shared out-of-band; there is no token-issuance endpoint here
 * and no per-request DB lookup — verification is a pure signature + exp/nbf
 * check against the current (and, during rotation, next) shared secret.
 */
export async function requireServiceToken(
  c: Context,
  next: Next,
): Promise<Response | void> {
  const authHeader = c.req.header('Authorization') ?? ''
  const [scheme, token] = authHeader.split(' ')

  if (scheme !== 'Bearer' || !token) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const secrets = getExternalJwtSecrets()
  for (const secret of secrets) {
    try {
      await jwtVerify(token, new TextEncoder().encode(secret), {
        algorithms: ['HS256'],
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      })
      return next()
    } catch {
      // try the next candidate secret (rotation window) before failing
    }
  }

  return c.json({ error: 'Unauthorized' }, 401)
}
