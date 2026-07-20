/**
 * Shared HS256 signing secrets for the English Coordinator external API.
 * Read live from process.env (not a frozen snapshot) so tests can control it,
 * matching the pattern in ./env.ts's validateEnv().
 *
 * Two slots support rotation: verification tries CURRENT then NEXT, so a new
 * secret can be issued and adopted before the old one is retired.
 */
export function getExternalJwtSecrets(): string[] {
  return [
    process.env.EXTERNAL_JWT_SECRET_CURRENT,
    process.env.EXTERNAL_JWT_SECRET_NEXT,
  ].filter((secret): secret is string => !!secret)
}
