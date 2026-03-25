#!/usr/bin/env bash
# deploy.sh — Build, publish, and deploy fluency-checker on AWS ECS Fargate
#
# Usage:
#   ./infra/aws/deploy.sh [flags]
#
# Flags:
#   --init          Run terraform init (required on first use or provider upgrade)
#   --set-secrets   Prompt for API keys and push them to AWS Secrets Manager
#   --plan          Show terraform plan only — does not apply or deploy
#   --destroy       Tear down all AWS infrastructure (prompts for confirmation)
#   --skip-build    Reuse existing dist/ and Docker image (skip build + push)
#   --skip-tf       Skip terraform apply (build + push + deploy only)
#
# Environment variables:
#   IMAGE_TAG       Full image tag to deploy. Defaults to registry:git-sha.
#
# Prerequisites:
#   terraform >= 1.6    https://developer.hashicorp.com/terraform/downloads
#   aws CLI v2          https://docs.aws.amazon.com/cli/latest/userguide/install-cliv2.html
#   docker              https://docs.docker.com/get-docker/
#   pnpm                https://pnpm.io/installation

set -euo pipefail

# ─── Paths ────────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
TF_DIR="$SCRIPT_DIR/terraform"

# ─── Colour helpers ───────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()    { echo -e "${CYAN}[deploy/aws]${NC} $*"; }
success() { echo -e "${GREEN}[deploy/aws]${NC} $*"; }
warn()    { echo -e "${YELLOW}[deploy/aws]${NC} $*"; }
error()   { echo -e "${RED}[deploy/aws] ERROR:${NC} $*" >&2; exit 1; }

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
check_cmd aws       "https://docs.aws.amazon.com/cli/latest/userguide/install-cliv2.html"
check_cmd docker    "https://docs.docker.com/get-docker/"
check_cmd pnpm      "https://pnpm.io/installation"

info "Verifying AWS credentials…"
aws sts get-caller-identity --query Arn --output text || \
  error "AWS credentials not configured. Run: aws configure  (or set AWS_* env vars)"

# ─── Read tfvars ──────────────────────────────────────────────────────────────
tfvar() {
  grep -E "^${1}\s*=" "$TF_DIR/terraform.tfvars" 2>/dev/null \
    | sed 's/.*= *"\(.*\)"/\1/' | tr -d '[:space:]' || true
}
AWS_REGION="${AWS_REGION:-$(tfvar aws_region)}"
APP_NAME="${APP_NAME:-$(tfvar app_name)}"
APP_NAME="${APP_NAME:-fluency-checker}"
AWS_REGION="${AWS_REGION:-us-east-1}"

ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
ECR_REGISTRY="${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

# ─── Terraform: init ──────────────────────────────────────────────────────────
if $DO_INIT; then
  info "Initialising Terraform providers…"
  terraform -chdir="$TF_DIR" init -upgrade
fi

# ─── Set secrets ──────────────────────────────────────────────────────────────
# Reads API keys from local env vars and pushes them to AWS Secrets Manager.
# Required env vars: OPENROUTER_API_KEY
# Run once before the first deploy, then again whenever you rotate keys.
if $DO_SET_SECRETS; then
  info "Pushing secrets to AWS Secrets Manager (region: ${AWS_REGION})…"

  [[ -n "${OPENROUTER_API_KEY:-}"            ]] || error "OPENROUTER_API_KEY is not set in the local environment."
  [[ -n "${GOOGLE_CLIENT_ID:-}"             ]] || error "GOOGLE_CLIENT_ID is not set in the local environment."
  [[ -n "${GOOGLE_CLIENT_SECRET:-}"         ]] || error "GOOGLE_CLIENT_SECRET is not set in the local environment."
  [[ -n "${R2_ACCOUNT_ID:-}"               ]] || error "R2_ACCOUNT_ID is not set in the local environment."
  [[ -n "${R2_ACCESS_KEY_ID:-}"            ]] || error "R2_ACCESS_KEY_ID is not set in the local environment."
  [[ -n "${R2_SECRET_ACCESS_KEY:-}"        ]] || error "R2_SECRET_ACCESS_KEY is not set in the local environment."
  [[ -n "${R2_BUCKET:-}"                   ]] || error "R2_BUCKET is not set in the local environment."

  set_secret() {
    local secret_name="${APP_NAME}-${1}"
    local value="$2"

    if aws secretsmanager describe-secret \
        --secret-id "$secret_name" \
        --region "$AWS_REGION" &>/dev/null; then
      aws secretsmanager put-secret-value \
        --secret-id "$secret_name" \
        --secret-string "$value" \
        --region "$AWS_REGION" \
        --query 'VersionId' --output text > /dev/null
      success "  Updated: ${secret_name}"
    else
      aws secretsmanager create-secret \
        --name "$secret_name" \
        --secret-string "$value" \
        --region "$AWS_REGION" \
        --query 'ARN' --output text > /dev/null
      success "  Created: ${secret_name}"
    fi
  }

  set_secret "openrouter-key"       "$OPENROUTER_API_KEY"
  set_secret "google-client-id"     "$GOOGLE_CLIENT_ID"
  set_secret "google-client-secret" "$GOOGLE_CLIENT_SECRET"
  set_secret "r2-account-id"        "$R2_ACCOUNT_ID"
  set_secret "r2-access-key-id"     "$R2_ACCESS_KEY_ID"
  set_secret "r2-secret-access-key" "$R2_SECRET_ACCESS_KEY"
  set_secret "r2-bucket"            "$R2_BUCKET"

  success "Secrets pushed. ECS will inject them on next task launch."
  $DO_PLAN || $DO_DESTROY || { $SKIP_TF && $SKIP_BUILD; } || exit 0
fi

# ─── Terraform: destroy ───────────────────────────────────────────────────────
if $DO_DESTROY; then
  warn "This will PERMANENTLY DESTROY all AWS resources for ${APP_NAME}."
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

# ─── Provision ECR first (so we can push the image before full apply) ─────────
if ! $SKIP_TF; then
  info "Provisioning ECR repository…"
  terraform -chdir="$TF_DIR" apply \
    -target=aws_ecr_repository.app \
    -target=aws_ecr_lifecycle_policy.app \
    -auto-approve
fi

ECR_REPO_URL=$(terraform -chdir="$TF_DIR" output -raw registry_url 2>/dev/null || \
  echo "${ECR_REGISTRY}/${APP_NAME}")

GIT_SHA=$(git -C "$ROOT_DIR" rev-parse --short HEAD)
IMAGE_TAG="${IMAGE_TAG:-${ECR_REPO_URL}:${GIT_SHA}}"
LATEST_TAG="${ECR_REPO_URL}:latest"

# ─── Build and push Docker image ──────────────────────────────────────────────
if ! $SKIP_BUILD; then
  info "Authenticating Docker to ECR…"
  aws ecr get-login-password --region "$AWS_REGION" \
    | docker login --username AWS --password-stdin "$ECR_REGISTRY"

  info "Building Docker image: ${IMAGE_TAG}"
  docker build \
    --platform linux/amd64 \
    --tag "$IMAGE_TAG" \
    --tag "$LATEST_TAG" \
    "$ROOT_DIR"

  info "Pushing image to ECR…"
  docker push "$IMAGE_TAG"
  docker push "$LATEST_TAG"
  success "Image pushed: ${IMAGE_TAG}"
else
  warn "Skipping Docker build/push (--skip-build). Using: ${IMAGE_TAG}"
fi

# ─── Full Terraform apply ─────────────────────────────────────────────────────
if ! $SKIP_TF; then
  info "Applying full Terraform configuration (image_tag=${GIT_SHA})…"
  terraform -chdir="$TF_DIR" apply \
    -var="image_tag=${GIT_SHA}" \
    -auto-approve
fi

# ─── Read outputs ─────────────────────────────────────────────────────────────
APP_URL=$(terraform           -chdir="$TF_DIR" output -raw app_url)
CF_DIST_ID=$(terraform        -chdir="$TF_DIR" output -raw cloudfront_distribution_id)
S3_BUCKET=$(terraform         -chdir="$TF_DIR" output -raw s3_bucket)
ECS_CLUSTER=$(terraform       -chdir="$TF_DIR" output -raw ecs_cluster)
ECS_SERVICE=$(terraform       -chdir="$TF_DIR" output -raw ecs_service)
LOG_GROUP=$(terraform         -chdir="$TF_DIR" output -raw log_group)

# ─── Sync frontend to S3 ─────────────────────────────────────────────────────
info "Syncing frontend dist/ → s3://${S3_BUCKET}/"
aws s3 sync "$ROOT_DIR/dist/" "s3://${S3_BUCKET}/" \
  --delete \
  --region "$AWS_REGION"

# ─── Invalidate CloudFront cache ──────────────────────────────────────────────
info "Invalidating CloudFront cache (distribution: ${CF_DIST_ID})…"
aws cloudfront create-invalidation \
  --distribution-id "$CF_DIST_ID" \
  --paths "/*" \
  --output text

# ─── Guard: verify secrets have values before launching tasks ─────────────────
check_secret() {
  local name="${APP_NAME}-${1}"
  aws secretsmanager get-secret-value \
    --secret-id "$name" \
    --region "$AWS_REGION" \
    --query 'SecretString' --output text &>/dev/null
}

if ! check_secret "openrouter-key" \
   || ! check_secret "google-client-id" || ! check_secret "google-client-secret" \
   || ! check_secret "r2-account-id" || ! check_secret "r2-access-key-id" \
   || ! check_secret "r2-secret-access-key" || ! check_secret "r2-bucket"; then
  error "Secrets have no values yet. Run first:\n  ./infra/aws/deploy.sh --set-secrets"
fi

# ─── Force new ECS deployment and wait for stability ─────────────────────────
info "Triggering ECS deployment (cluster: ${ECS_CLUSTER})…"
aws ecs update-service \
  --cluster "$ECS_CLUSTER" \
  --service "$ECS_SERVICE" \
  --force-new-deployment \
  --region "$AWS_REGION" \
  --query 'service.serviceArn' --output text > /dev/null

diagnose_ecs() {
  warn "Fetching stopped task reasons…"
  local task_arn
  task_arn=$(aws ecs list-tasks \
    --cluster "$ECS_CLUSTER" \
    --desired-status STOPPED \
    --region "$AWS_REGION" \
    --query 'taskArns[0]' --output text 2>/dev/null)

  if [[ -n "$task_arn" && "$task_arn" != "None" ]]; then
    aws ecs describe-tasks \
      --cluster "$ECS_CLUSTER" \
      --tasks "$task_arn" \
      --region "$AWS_REGION" \
      --query 'tasks[0].{stopCode:stopCode,reason:stoppedReason,container:containers[0].reason}' \
      --output table
  else
    warn "No stopped tasks found — task may have never launched."
    warn "Check that the image exists in ECR:"
    aws ecr describe-images \
      --repository-name "$APP_NAME" \
      --region "$AWS_REGION" \
      --query 'imageDetails[*].{tag:imageTags[0],pushed:imagePushedAt}' \
      --output table 2>/dev/null || warn "No images found in ECR — run without --skip-build."
  fi

  warn "Recent logs:"
  aws logs tail "$LOG_GROUP" --since 5m --region "$AWS_REGION" 2>/dev/null || true
  error "Deployment failed. Full logs:\n  aws logs tail ${LOG_GROUP} --follow --region ${AWS_REGION}"
}

info "Waiting for ECS service to stabilise (timeout: 5 min)…"
WAIT_SECONDS=300
POLL_INTERVAL=15
ELAPSED=0
while [[ $ELAPSED -lt $WAIT_SECONDS ]]; do
  STATUS=$(aws ecs describe-services \
    --cluster "$ECS_CLUSTER" \
    --services "$ECS_SERVICE" \
    --region "$AWS_REGION" \
    --query 'services[0].{running:runningCount,desired:desiredCount,pending:pendingCount}' \
    --output text)
  RUNNING=$(echo "$STATUS" | awk '{print $2}')
  DESIRED=$(echo "$STATUS" | awk '{print $1}')
  PENDING=$(echo "$STATUS" | awk '{print $3}')
  echo "  running=${RUNNING} desired=${DESIRED} pending=${PENDING} (${ELAPSED}s elapsed)"
  if [[ "$RUNNING" == "$DESIRED" && "$DESIRED" -gt 0 && "$PENDING" == "0" ]]; then
    break
  fi
  sleep $POLL_INTERVAL
  ELAPSED=$((ELAPSED + POLL_INTERVAL))
done

if [[ "$RUNNING" != "$DESIRED" || "$DESIRED" -eq 0 ]]; then
  diagnose_ecs
fi

# ─── Done ────────────────────────────────────────────────────────────────────
success "Deployment complete!"
echo ""
echo -e "  ${GREEN}App URL:${NC}        ${APP_URL}"
echo -e "  ${GREEN}Image:${NC}          ${IMAGE_TAG}"
echo -e "  ${GREEN}Logs:${NC}           aws logs tail ${LOG_GROUP} --follow --region ${AWS_REGION}"
echo -e "  ${GREEN}Rotate secrets:${NC} ./infra/aws/deploy.sh --set-secrets"
echo ""
