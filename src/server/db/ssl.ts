// Hostnames for Postgres instances that don't speak SSL: localhost/127.0.0.1
// (running the server directly on the host) and `db` (this project's own
// docker-compose service name, reached over Docker's internal network).
// Cloud databases (RDS, Cloud SQL) require SSL and don't match any of these.
const NO_SSL_HOSTNAMES = new Set(['localhost', '127.0.0.1', 'db'])

/**
 * Exact hostname match via URL parsing — not substring matching, which a
 * hostname like "evil-db.example.com" could defeat.
 */
export function resolveSsl(
  connectionString: string,
): false | { rejectUnauthorized: boolean } {
  const { hostname } = new URL(connectionString)
  return NO_SSL_HOSTNAMES.has(hostname) ? false : { rejectUnauthorized: false }
}
