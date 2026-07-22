#!/usr/bin/env bash
# docker-entrypoint.sh
#
# Runs inside the container on every startup.
#
# Set CLOUD_PROVIDER=local|aws|railway|gcp (defaults to local).

set -euo pipefail

CLOUD="${CLOUD_PROVIDER:-local}"
MIGRATE_CMD="pnpm db:migrate"

# ─── local mode ───────────────────────────────────────────────────────────────
if [[ "$CLOUD" == "local" ]]; then
  [[ -n "${DATABASE_URL:-}"        ]] || { echo "[entrypoint] ERROR: DATABASE_URL not set" >&2; exit 1; }
  [[ -n "${OPENROUTER_API_KEY:-}"  ]] || { echo "[entrypoint] ERROR: OPENROUTER_API_KEY not set" >&2; exit 1; }
  echo "[entrypoint] Running in local mode — using env vars as-is."

# ─── AWS mode — ECS should have injected all secrets ─────────────────────────
elif [[ "$CLOUD" == "aws" ]]; then
  [[ -n "${DATABASE_URL:-}"        ]] || { echo "[entrypoint] ERROR: DATABASE_URL not injected by ECS." >&2; exit 1; }
  [[ -n "${OPENROUTER_API_KEY:-}"  ]] || { echo "[entrypoint] ERROR: OPENROUTER_API_KEY not injected by ECS." >&2; exit 1; }
  echo "[entrypoint] Secrets injected by ECS."

# ─── Railway mode — env vars set via Railway dashboard ────────────────────────
elif [[ "$CLOUD" == "railway" ]]; then
  [[ -n "${DATABASE_URL:-}"        ]] || { echo "[entrypoint] ERROR: DATABASE_URL not set. Add PostgreSQL plugin in Railway." >&2; exit 1; }
  [[ -n "${OPENROUTER_API_KEY:-}"  ]] || { echo "[entrypoint] ERROR: OPENROUTER_API_KEY not set in Railway variables." >&2; exit 1; }
  echo "[entrypoint] Running on Railway."

# ─── GCP mode — backend-only external API on Cloud Run, Secret Manager
# injects secrets. This deployment has no interactive DATABASE_URL/schema at
# all — only the lean external schema/DB, connected via the Cloud SQL
# connector (CLOUD_SQL_INSTANCE_CONNECTION_NAME + EXTERNAL_DB_*), not a plain
# connection string — Cloud Run has no static egress IP to allowlist on the
# instance. ───────────────────────────────────────────────────────────────────
elif [[ "$CLOUD" == "gcp" ]]; then
  [[ -n "${CLOUD_SQL_INSTANCE_CONNECTION_NAME:-}" ]] || { echo "[entrypoint] ERROR: CLOUD_SQL_INSTANCE_CONNECTION_NAME not set." >&2; exit 1; }
  [[ -n "${EXTERNAL_DB_USER:-}"                   ]] || { echo "[entrypoint] ERROR: EXTERNAL_DB_USER not set." >&2; exit 1; }
  [[ -n "${EXTERNAL_DB_PASSWORD:-}"               ]] || { echo "[entrypoint] ERROR: EXTERNAL_DB_PASSWORD not injected by Secret Manager." >&2; exit 1; }
  [[ -n "${EXTERNAL_DB_NAME:-}"                   ]] || { echo "[entrypoint] ERROR: EXTERNAL_DB_NAME not set." >&2; exit 1; }
  [[ -n "${OPENROUTER_API_KEY:-}"                  ]] || { echo "[entrypoint] ERROR: OPENROUTER_API_KEY not injected by Secret Manager." >&2; exit 1; }
  [[ -n "${EXTERNAL_JWT_SECRET_CURRENT:-}"         ]] || { echo "[entrypoint] ERROR: EXTERNAL_JWT_SECRET_CURRENT not injected by Secret Manager." >&2; exit 1; }
  echo "[entrypoint] Running on GCP Cloud Run (external API only)."
  MIGRATE_CMD="pnpm db:migrate:external"

else
  echo "[entrypoint] ERROR: Unknown CLOUD_PROVIDER='$CLOUD'. Must be 'local', 'aws', 'railway', or 'gcp'." >&2
  exit 1
fi

# ─── Database migrations ──────────────────────────────────────────────────────

echo "[entrypoint] Running database migrations…"
$MIGRATE_CMD

# ─── Start server ─────────────────────────────────────────────────────────────

echo "[entrypoint] Starting server…"
exec node --import tsx/esm src/server/index.ts
