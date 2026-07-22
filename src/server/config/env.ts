function get(key: string, fallback = ''): string {
  return process.env[key] ?? fallback
}

export const env = {
  DATABASE_URL: get('DATABASE_URL'),
  CORS_ORIGIN: get('CORS_ORIGIN', 'http://localhost:8081'),
  GOOGLE_CLIENT_ID: get('GOOGLE_CLIENT_ID'),
  GOOGLE_CLIENT_SECRET: get('GOOGLE_CLIENT_SECRET'),
  OPENROUTER_API_KEY: get('OPENROUTER_API_KEY'),
  R2_ACCOUNT_ID: get('R2_ACCOUNT_ID'),
  R2_BUCKET: get('R2_BUCKET'),
  R2_ACCESS_KEY_ID: get('R2_ACCESS_KEY_ID'),
  R2_SECRET_ACCESS_KEY: get('R2_SECRET_ACCESS_KEY'),
  // Optional — overrides the R2 endpoint for local dev (e.g. a MinIO
  // container via docker-compose). Unset in production; R2_ACCOUNT_ID
  // constructs the real R2 endpoint instead.
  R2_ENDPOINT: get('R2_ENDPOINT'),
  PORT: get('PORT', '8082'),
} as const

// The GCP/external-API deployment has no interactive DB, Google OAuth, or R2
// — it uses EXTERNAL_DB_*/GCS_* instead, already validated separately by
// docker-entrypoint.sh's gcp mode. Only OPENROUTER_API_KEY is shared.
const REQUIRED_KEYS =
  process.env.CLOUD_PROVIDER === 'gcp'
    ? (['OPENROUTER_API_KEY'] as const)
    : ([
        'DATABASE_URL',
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
        'OPENROUTER_API_KEY',
        'R2_ACCOUNT_ID',
        'R2_BUCKET',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
      ] as const)

export function validateEnv(): void {
  // Check process.env directly (not the frozen `env` snapshot) so tests can control it
  const missing = REQUIRED_KEYS.filter((k) => !process.env[k])
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}\nCheck your .env file.`,
    )
  }
}
