#!/usr/bin/env bash
# docker-entrypoint.sh
#
# Runs inside the container on every startup.
#
# Set CLOUD_PROVIDER=local|aws|railway (defaults to local).

set -euo pipefail

CLOUD="${CLOUD_PROVIDER:-local}"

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

else
  echo "[entrypoint] ERROR: Unknown CLOUD_PROVIDER='$CLOUD'. Must be 'local', 'aws', or 'railway'." >&2
  exit 1
fi

# ─── Database migrations ──────────────────────────────────────────────────────

echo "[entrypoint] Running database migrations…"
pnpm db:migrate

# ─── Start server ─────────────────────────────────────────────────────────────

echo "[entrypoint] Starting server…"
exec node --import tsx/esm src/server/index.ts
