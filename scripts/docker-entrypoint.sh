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
#
# Set CLOUD_PROVIDER=local|aws (defaults to local).

set -euo pipefail

CLOUD="${CLOUD_PROVIDER:-local}"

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

else
  echo "[entrypoint] ERROR: Unknown CLOUD_PROVIDER='$CLOUD'. Must be 'local' or 'aws'." >&2
  exit 1
fi

# ─── Database migrations ──────────────────────────────────────────────────────

echo "[entrypoint] Running database migrations…"
pnpm db:migrate

# ─── Start server ─────────────────────────────────────────────────────────────

echo "[entrypoint] Starting API server…"
exec tsx server/index.ts
