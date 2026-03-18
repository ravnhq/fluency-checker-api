#!/usr/bin/env bash
# docker-entrypoint.sh
#
# Runs inside the container on every startup.
#
# Secret resolution strategy:
#   local            — all env vars (DATABASE_URL, OPENAI_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY)
#                      must already be set in the environment (from .env via docker-compose or
#                      passed directly). No fetch is performed.
#   AWS (ECS Fargate) — ECS injects DATABASE_URL, OPENAI_API_KEY, and GOOGLE_GENERATIVE_AI_API_KEY
#                       as plain env vars before the container starts. No fetch needed.
#   GCP (Compute Engine VM) — fetches secrets from GCP Secret Manager at runtime
#                              using the host VM's service account token.
#
# Set CLOUD_PROVIDER=local|aws|gcp (defaults to gcp).

set -euo pipefail

CLOUD="${CLOUD_PROVIDER:-gcp}"

# ─── local mode ───────────────────────────────────────────────────────────────
if [[ "$CLOUD" == "local" ]]; then
  [[ -n "${DATABASE_URL:-}"                    ]] || { echo "[entrypoint] ERROR: DATABASE_URL not set" >&2; exit 1; }
  [[ -n "${OPENAI_API_KEY:-}"                  ]] || { echo "[entrypoint] ERROR: OPENAI_API_KEY not set" >&2; exit 1; }
  [[ -n "${GOOGLE_GENERATIVE_AI_API_KEY:-}"    ]] || { echo "[entrypoint] ERROR: GOOGLE_GENERATIVE_AI_API_KEY not set" >&2; exit 1; }
  echo "[entrypoint] Running in local mode — using env vars as-is."

# ─── AWS mode — ECS should have injected all secrets ─────────────────────────
elif [[ "$CLOUD" == "aws" ]]; then
  [[ -n "${DATABASE_URL:-}"                    ]] || { echo "[entrypoint] ERROR: DATABASE_URL not injected by ECS." >&2; exit 1; }
  [[ -n "${OPENAI_API_KEY:-}"                  ]] || { echo "[entrypoint] ERROR: OPENAI_API_KEY not injected by ECS." >&2; exit 1; }
  [[ -n "${GOOGLE_GENERATIVE_AI_API_KEY:-}"    ]] || { echo "[entrypoint] ERROR: GOOGLE_GENERATIVE_AI_API_KEY not injected by ECS." >&2; exit 1; }
  echo "[entrypoint] Secrets injected by ECS."

# ─── GCP mode — fetch from Secret Manager if any are missing ─────────────────
else
  if [[ -z "${DATABASE_URL:-}" ]] || [[ -z "${OPENAI_API_KEY:-}" ]] || [[ -z "${GOOGLE_GENERATIVE_AI_API_KEY:-}" ]]; then
    METADATA_ROOT="http://metadata.google.internal/computeMetadata/v1"

    gcp_token() {
      curl -sf -H "Metadata-Flavor: Google" \
        "${METADATA_ROOT}/instance/service-accounts/default/token" \
        | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])"
    }

    if [[ -z "${GCP_PROJECT_ID:-}" ]]; then
      echo "[entrypoint] Reading project ID from GCP instance metadata…"
      GCP_PROJECT_ID=$(curl -sf -H "Metadata-Flavor: Google" \
        "${METADATA_ROOT}/project/project-id")
    fi

    fetch_gcp_secret() {
      local name="$1"
      local token
      token=$(gcp_token)
      curl -sf \
        -H "Authorization: Bearer $token" \
        "https://secretmanager.googleapis.com/v1/projects/${GCP_PROJECT_ID}/secrets/${name}/versions/latest:access" \
        | python3 -c "
import sys, json, base64
print(base64.b64decode(json.load(sys.stdin)['payload']['data']).decode(), end='')
"
    }

    APP_NAME="${APP_NAME:-fluency-checker}"
    echo "[entrypoint] Fetching secrets from GCP Secret Manager (project: ${GCP_PROJECT_ID})…"

    export DATABASE_URL=$(fetch_gcp_secret "${APP_NAME}-database-url")
    export OPENAI_API_KEY=$(fetch_gcp_secret "${APP_NAME}-openai-key")
    export GOOGLE_GENERATIVE_AI_API_KEY=$(fetch_gcp_secret "${APP_NAME}-google-key")

    echo "[entrypoint] Secrets loaded from GCP Secret Manager."
  else
    echo "[entrypoint] Secrets already present in environment."
  fi
fi

# ─── Database migrations ──────────────────────────────────────────────────────

echo "[entrypoint] Running database migrations…"
pnpm db:migrate

# ─── Start server ─────────────────────────────────────────────────────────────

echo "[entrypoint] Starting API server…"
exec tsx server/index.ts
