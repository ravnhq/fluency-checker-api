import type { Context, Next } from 'hono'
import { OAuth2Client } from 'google-auth-library'
import { getCloudTasksConfig } from '../config/external-env'

const client = new OAuth2Client()

/**
 * Guards POST /internal/process/:id — reachable only by Cloud Tasks itself,
 * never by English Coordinator (which uses requireServiceToken on a
 * completely different route tree). Cloud Tasks attaches a Google-signed
 * OIDC token when the task is created; this verifies the signature via
 * Google's public certs and confirms it was minted for the expected
 * service account, so nothing else can trigger processing directly.
 *
 * Can't be meaningfully tested end-to-end without a real Cloud Tasks queue
 * and service account — see the GCP deployment plan.
 */
export async function requireCloudTasksAuth(
  c: Context,
  next: Next,
): Promise<Response | void> {
  const config = getCloudTasksConfig()
  if (!config) {
    return c.json({ error: 'Cloud Tasks is not configured' }, 503)
  }

  const authHeader = c.req.header('Authorization') ?? ''
  const [scheme, token] = authHeader.split(' ')
  if (scheme !== 'Bearer' || !token) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  try {
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: config.internalBaseUrl,
    })
    const payload = ticket.getPayload()
    if (!payload?.email || payload.email !== config.serviceAccountEmail) {
      return c.json({ error: 'Unauthorized' }, 401)
    }
    return next()
  } catch (err) {
    console.error('[cloudTasksAuth] token verification failed', err)
    return c.json({ error: 'Unauthorized' }, 401)
  }
}
