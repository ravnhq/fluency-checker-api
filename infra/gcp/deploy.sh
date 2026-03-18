#!/usr/bin/env bash
# deploy.sh — Build, publish, and deploy fluency-checker on GCP
#
# Usage:
#   ./infra/deploy.sh [flags]
#
# Flags:
#   --init          Run terraform init (required on first use or provider upgrade)
#   --set-secrets   Prompt for API keys and push them to GCP Secret Manager
#   --plan          Show terraform plan only — does not apply or deploy
#   --destroy       Tear down all GCP infrastructure (prompts for confirmation)
#   --skip-build    Reuse existing dist/ and Docker image (skip build + push)
#   --skip-tf       Skip terraform apply (build + push + deploy only)
#
# Environment variables:
#   SSH_KEY_PATH    Path to private SSH key. Defaults to ~/.ssh/id_ed25519.
#   SSH_USER        Overrides ssh_user from terraform.tfvars. Defaults to "deploy".
#   IMAGE_TAG       Full image tag to deploy. Defaults to the tag built this run.
#
# Prerequisites (must be installed locally):
#   terraform >= 1.6    https://developer.hashicorp.com/terraform/downloads
#   gcloud CLI          https://cloud.google.com/sdk/docs/install
#   docker              https://docs.docker.com/get-docker/
#   pnpm                https://pnpm.io/installation
#   rsync, ssh

set -euo pipefail

# ─── Paths ────────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
TF_DIR="$SCRIPT_DIR/terraform"

# ─── Colour helpers ───────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()    { echo -e "${CYAN}[deploy]${NC} $*"; }
success() { echo -e "${GREEN}[deploy]${NC} $*"; }
warn()    { echo -e "${YELLOW}[deploy]${NC} $*"; }
error()   { echo -e "${RED}[deploy] ERROR:${NC} $*" >&2; exit 1; }

# ─── Flags ────────────────────────────────────────────────────────────────────
DO_INIT=false
DO_SET_SECRETS=false
DO_PLAN=false
DO_DESTROY=false
SKIP_BUILD=false
SKIP_TF=false

for arg in "$@"; do
  case "$arg" in
    --init)         DO_INIT=true ;;
    --set-secrets)  DO_SET_SECRETS=true ;;
    --plan)         DO_PLAN=true ;;
    --destroy)      DO_DESTROY=true ;;
    --skip-build)   SKIP_BUILD=true ;;
    --skip-tf)      SKIP_TF=true ;;
    *) error "Unknown flag: $arg" ;;
  esac
done

# ─── Prerequisites ────────────────────────────────────────────────────────────
check_cmd() { command -v "$1" &>/dev/null || error "'$1' not installed. See: $2"; }
check_cmd terraform "https://developer.hashicorp.com/terraform/downloads"
check_cmd gcloud    "https://cloud.google.com/sdk/docs/install"
check_cmd docker    "https://docs.docker.com/get-docker/"
check_cmd rsync     "brew install rsync  (macOS) | apt install rsync  (Linux)"
check_cmd pnpm      "https://pnpm.io/installation"

info "Verifying gcloud authentication…"
gcloud auth print-access-token &>/dev/null || \
  error "Not authenticated. Run:\n  gcloud auth login\n  gcloud auth application-default login"

# ─── Read tfvars for project_id, region, app_name ────────────────────────────
# Used before terraform outputs are available (e.g. --set-secrets, --init).
tfvar() {
  grep -E "^${1}\s*=" "$TF_DIR/terraform.tfvars" 2>/dev/null \
    | sed 's/.*= *"\(.*\)"/\1/' | tr -d '[:space:]' || true
}
PROJECT_ID="${PROJECT_ID:-$(tfvar project_id)}"
REGION="${REGION:-$(tfvar region)}"
APP_NAME="${APP_NAME:-$(tfvar app_name)}"
APP_NAME="${APP_NAME:-fluency-checker}"

[[ -n "$PROJECT_ID" ]] || error "project_id not found in terraform.tfvars"
[[ -n "$REGION"     ]] || error "region not found in terraform.tfvars"

REGISTRY="${REGION}-docker.pkg.dev/${PROJECT_ID}/${APP_NAME}"

# ─── Terraform: init ──────────────────────────────────────────────────────────
if $DO_INIT; then
  info "Initialising Terraform providers…"
  terraform -chdir="$TF_DIR" init -upgrade
fi

# ─── Set secrets ──────────────────────────────────────────────────────────────
# Reads API keys from local env vars and pushes them to GCP Secret Manager.
# Required env vars: OPENAI_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY
# Run once before the first deploy, then again whenever you rotate keys.
if $DO_SET_SECRETS; then
  info "Pushing secrets to GCP Secret Manager (project: ${PROJECT_ID})…"

  [[ -n "${OPENAI_API_KEY:-}"               ]] || error "OPENAI_API_KEY is not set in the local environment."
  [[ -n "${GOOGLE_GENERATIVE_AI_API_KEY:-}" ]] || error "GOOGLE_GENERATIVE_AI_API_KEY is not set in the local environment."

  set_secret() {
    local secret_name="${APP_NAME}-${1}"
    local value="$2"

    if ! gcloud secrets describe "$secret_name" --project="$PROJECT_ID" &>/dev/null; then
      gcloud secrets create "$secret_name" \
        --project="$PROJECT_ID" \
        --replication-policy="automatic" \
        --quiet
    fi

    printf '%s' "$value" \
      | gcloud secrets versions add "$secret_name" \
          --project="$PROJECT_ID" \
          --data-file=- \
          --quiet

    success "  Updated: ${secret_name}"
  }

  set_secret "openai-key" "$OPENAI_API_KEY"
  set_secret "google-key" "$GOOGLE_GENERATIVE_AI_API_KEY"

  success "Secrets pushed. The VM will fetch them automatically on next container start."
  # Exit unless another action flag was also passed.
  $DO_PLAN || $DO_DESTROY || { $SKIP_TF && $SKIP_BUILD; } || exit 0
fi

# ─── Terraform: destroy ───────────────────────────────────────────────────────
if $DO_DESTROY; then
  warn "This will PERMANENTLY DESTROY all GCP resources for ${APP_NAME}."
  read -r -p "Type 'destroy' to confirm: " confirm
  [[ "$confirm" == "destroy" ]] || error "Aborted."
  terraform -chdir="$TF_DIR" destroy -auto-approve
  success "Infrastructure destroyed."
  exit 0
fi

# ─── Terraform: plan ──────────────────────────────────────────────────────────
if $DO_PLAN; then
  info "Running terraform plan…"
  terraform -chdir="$TF_DIR" plan
  exit 0
fi

# ─── Terraform: apply ─────────────────────────────────────────────────────────
if ! $SKIP_TF; then
  info "Applying Terraform configuration…"
  terraform -chdir="$TF_DIR" apply -auto-approve
fi

# ─── Read Terraform outputs ───────────────────────────────────────────────────
info "Reading Terraform outputs…"
STATIC_IP=$(terraform -chdir="$TF_DIR" output -raw static_ip)
APP_URL=$(terraform   -chdir="$TF_DIR" output -raw app_url)
REGISTRY_URL=$(terraform -chdir="$TF_DIR" output -raw registry_url)

SSH_KEY="${SSH_KEY_PATH:-$HOME/.ssh/id_ed25519}"
REMOTE_USER="${SSH_USER:-$(tfvar ssh_user)}"
REMOTE_USER="${REMOTE_USER:-deploy}"
REMOTE="${REMOTE_USER}@${STATIC_IP}"
APP_DIR="/opt/${APP_NAME}"
SSH_OPTS="-i $SSH_KEY -o StrictHostKeyChecking=no -o ConnectTimeout=30"

# ─── Wait for SSH ─────────────────────────────────────────────────────────────
info "Waiting for SSH on ${STATIC_IP} (first boot can take ~2 min)…"
for i in $(seq 1 30); do
  if ssh $SSH_OPTS "$REMOTE" true &>/dev/null; then
    success "SSH ready."
    break
  fi
  [[ $i -eq 30 ]] && error "Timed out. Check the GCP serial console for bootstrap errors."
  echo "  attempt $i/30 — retrying in 10s…"
  sleep 10
done

# ─── Build frontend ───────────────────────────────────────────────────────────
if ! $SKIP_BUILD; then
  info "Installing dependencies…"
  (cd "$ROOT_DIR" && pnpm install --frozen-lockfile)

  info "Type-checking…"
  (cd "$ROOT_DIR" && pnpm tsc --noEmit)

  info "Building frontend…"
  (cd "$ROOT_DIR" && pnpm build)
else
  warn "Skipping frontend build (--skip-build)."
  [[ -d "$ROOT_DIR/dist" ]] || error "No dist/ folder. Run without --skip-build first."
fi

# ─── Build and push Docker image ──────────────────────────────────────────────
IMAGE_TAG="${IMAGE_TAG:-${REGISTRY_URL}:$(git -C "$ROOT_DIR" rev-parse --short HEAD)}"
LATEST_TAG="${REGISTRY_URL}:latest"

if ! $SKIP_BUILD; then
  info "Authenticating Docker to Artifact Registry…"
  gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet

  info "Building Docker image: ${IMAGE_TAG}"
  docker build \
    --platform linux/amd64 \
    --tag "$IMAGE_TAG" \
    --tag "$LATEST_TAG" \
    "$ROOT_DIR"

  info "Pushing image to Artifact Registry…"
  docker push "$IMAGE_TAG"
  docker push "$LATEST_TAG"
  success "Image pushed: ${IMAGE_TAG}"
else
  warn "Skipping Docker build/push (--skip-build). Using: ${IMAGE_TAG}"
fi

# ─── Sync frontend build to VM ────────────────────────────────────────────────
info "Syncing frontend dist/ → ${REMOTE}:${APP_DIR}/dist/"
rsync -az --delete \
  -e "ssh $SSH_OPTS" \
  "$ROOT_DIR/dist/" \
  "$REMOTE:$APP_DIR/dist/"

# ─── Remote: pull image + run container ───────────────────────────────────────
info "Deploying container on ${STATIC_IP}…"
ssh $SSH_OPTS "$REMOTE" bash <<REMOTE_SCRIPT
set -euo pipefail

IMAGE_TAG="${IMAGE_TAG}"
APP_DIR="${APP_DIR}"
APP_NAME="${APP_NAME}"
PROJECT_ID="${PROJECT_ID}"
REGION="${REGION}"
CORS_ORIGIN="${APP_URL}"

echo "--- Authenticating Docker to Artifact Registry ---"
gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet 2>/dev/null || true

echo "--- Pulling image: \${IMAGE_TAG} ---"
docker pull "\$IMAGE_TAG"

echo "--- Stopping existing container (if running) ---"
docker stop "\$APP_NAME" 2>/dev/null || true
docker rm   "\$APP_NAME" 2>/dev/null || true

echo "--- Starting new container ---"
docker run -d \\
  --name "\$APP_NAME" \\
  --restart unless-stopped \\
  --network host \\
  -e NODE_ENV=production \\
  -e CLOUD_PROVIDER=gcp \\
  -e CORS_ORIGIN="\$CORS_ORIGIN" \\
  -e APP_NAME="\$APP_NAME" \\
  -e GCP_PROJECT_ID="\$PROJECT_ID" \\
  "\$IMAGE_TAG"

echo "--- Reloading Nginx ---"
sudo nginx -t && sudo systemctl reload nginx

echo "--- Container status ---"
docker ps --filter "name=\$APP_NAME" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"

echo "--- Recent container logs ---"
sleep 3
docker logs --tail 30 "\$APP_NAME"
REMOTE_SCRIPT

# ─── Done ────────────────────────────────────────────────────────────────────
success "Deployment complete!"
echo ""
echo -e "  ${GREEN}App URL:${NC}      ${APP_URL}"
echo -e "  ${GREEN}Server IP:${NC}    ${STATIC_IP}"
echo -e "  ${GREEN}Image:${NC}        ${IMAGE_TAG}"
echo -e "  ${GREEN}SSH:${NC}          ssh -i ${SSH_KEY} ${REMOTE}"
echo -e "  ${GREEN}Logs:${NC}         ssh -i ${SSH_KEY} ${REMOTE} 'docker logs -f ${APP_NAME}'"
echo -e "  ${GREEN}Rotate secrets:${NC} ./infra/deploy.sh --set-secrets"
echo ""
