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

export interface GcsConfig {
  bucket: string
  projectId: string
  /** Set for local dev — points the client at fake-gcs-server instead of real GCS. */
  emulatorHost?: string
  /**
   * Local service-account-key-based signing, for presigned URLs against
   * fake-gcs-server. Production swaps this for keyless `signBlob` using the
   * Cloud Run service's own identity — no key ever stored — once real GCP
   * IAM access exists (see the GCP deployment plan).
   */
  clientEmail?: string
  privateKey?: string
}

export function getGcsConfig(): GcsConfig {
  return {
    bucket: process.env.GCS_BUCKET ?? '',
    projectId: process.env.GCS_PROJECT_ID || 'fluency-checker-local',
    emulatorHost: process.env.GCS_EMULATOR_HOST || undefined,
    clientEmail: process.env.GCS_CLIENT_EMAIL || undefined,
    privateKey: process.env.GCS_PRIVATE_KEY || undefined,
  }
}

/**
 * Cloud Tasks config for the "real queue" processing mode. Unset
 * (CLOUD_TASKS_QUEUE absent) means "direct" mode — process jobs in-process,
 * today's behavior — since no GCP project/queue exists yet. See
 * services/external-queue.ts.
 */
export interface CloudTasksConfig {
  projectId: string
  location: string
  queue: string
  /** Full base URL of this service, e.g. https://fluency-checker-xyz.a.run.app */
  internalBaseUrl: string
  /** Service account Cloud Tasks uses to sign the OIDC token on each task. */
  serviceAccountEmail: string
}

export function getCloudTasksConfig(): CloudTasksConfig | null {
  const queue = process.env.CLOUD_TASKS_QUEUE
  if (!queue) return null

  return {
    projectId: process.env.CLOUD_TASKS_PROJECT_ID ?? '',
    location: process.env.CLOUD_TASKS_LOCATION ?? '',
    queue,
    internalBaseUrl: process.env.CLOUD_TASKS_INTERNAL_BASE_URL ?? '',
    serviceAccountEmail: process.env.CLOUD_TASKS_SERVICE_ACCOUNT_EMAIL ?? '',
  }
}
