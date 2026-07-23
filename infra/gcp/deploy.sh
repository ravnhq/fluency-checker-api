#!/usr/bin/env bash
# deploy.sh — Build, publish, and deploy fluency-checker's EXTERNAL API to
# GCP Cloud Run.
#
# DRAFT — written before GCP admin permissions were available (no project,
# Artifact Registry repo, Cloud SQL instance, Cloud Tasks queue, or GCS
# bucket exist yet). Nothing here has been run. Expect to adjust flag names,
# resource names, and IAM bindings once real access exists — see the GCP
# deployment plan's Track B for what's still pending.
#
# This deploys ONLY the backend-only image (Dockerfile's `runner-backend`
# target) that serves /api/v1/external/* for English Coordinator. The
# interactive product's own AWS deployment (infra/aws/) is separate and
# untouched by this script.
#
# Deliberately NOT a Terraform port of infra/aws/ — Cloud Run collapses the
# ALB + ECS cluster/service/task-def + CloudFront + S3 resources that
# justify Terraform on the AWS side into one resource. A plain gcloud
# script is proportionate to that much flatter footprint; revisit if the
# GCP footprint grows (multiple environments, more services).
#
# Usage:
#   ./infra/gcp/deploy.sh [flags]
#
# Flags:
#   --init          One-time setup: enable required APIs, create the
#                   Artifact Registry repo, the Cloud Tasks queue, and the
#                   GCS bucket. Idempotent — safe to re-run.
#   --set-secrets   Prompt for API keys and push them to Secret Manager.
#   --skip-build    Reuse the existing image (skip build + push).
#   --destroy       Delete the Cloud Run service (prompts for confirmation).
#                   Does NOT delete the Artifact Registry repo, Cloud SQL
#                   instance, GCS bucket, or Cloud Tasks queue — those hold
#                   state/data and need a deliberate, separate teardown.
#
# Environment variables (all have defaults — override as needed):
#   GCP_PROJECT_ID                      GCP project ID. No default — required.
#   GCP_REGION                          Default: us-central1
#   APP_NAME                            Default: fluency-checker-external
#   IMAGE_TAG                           Full image tag to deploy. Defaults to
#                                        registry:git-sha.
#   CLOUD_SQL_INSTANCE_CONNECTION_NAME  "project:region:instance" for an
#                                        already-provisioned Cloud SQL
#                                        instance. No default — required to
#                                        deploy (not created by this script;
#                                        see the GCP deployment plan's Cloud
#                                        SQL provisioning item).
#   EXTERNAL_DB_NAME                    Default: fluency_external
#   EXTERNAL_DB_USER                    Default: postgres
#
# Prerequisites:
#   gcloud CLI    https://cloud.google.com/sdk/docs/install
#   docker        https://docs.docker.com/get-docker/
#   pnpm          https://pnpm.io/installation

set -euo pipefail

# ─── Paths ────────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

# ─── Colour helpers ───────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()    { echo -e "${CYAN}[deploy/gcp]${NC} $*"; }
success() { echo -e "${GREEN}[deploy/gcp]${NC} $*"; }
warn()    { echo -e "${YELLOW}[deploy/gcp]${NC} $*"; }
error()   { echo -e "${RED}[deploy/gcp] ERROR:${NC} $*" >&2; exit 1; }

# Runs a `gcloud ... create` command, treating "already exists" as success
# (idempotent re-runs) but surfacing any other failure loudly instead of
# silently swallowing it — a plain `2>/dev/null || warn "already exists"`
# masks real errors (wrong length, bad name, quota, auth) as if the resource
# were already there.
create_if_missing() {
  local description="$1"; shift
  local output
  if output=$("$@" 2>&1); then
    return 0
  fi
  # GCS's own "already own it" 409 doesn't contain the string "already
  # exists" — match both phrasings rather than assuming one wording.
  if grep -qiE "already exists|already own" <<<"$output"; then
    warn "${description} already exists — skipping."
    return 0
  fi
  error "Failed to create ${description}:"$'\n'"$output"
}

# Runs an IAM-binding command with retries — a just-created service account
# can take several seconds to propagate before other IAM calls recognize it
# as a valid member, so the first attempt right after `create_if_missing`
# creates a fresh SA can fail transiently. Retries with a short backoff and
# only errors out (loudly, with the real message) once attempts are exhausted.
retry_iam() {
  local description="$1"; shift
  local attempt output
  for attempt in 1 2 3 4 5; do
    if output=$("$@" 2>&1); then
      return 0
    fi
    if (( attempt < 5 )); then
      sleep 5
    fi
  done
  error "Failed to ${description} after 5 attempts:"$'\n'"$output"
}

# ─── Flags ────────────────────────────────────────────────────────────────────
DO_INIT=false
DO_SET_SECRETS=false
DO_DESTROY=false
SKIP_BUILD=false

for arg in "$@"; do
  case "$arg" in
    --init)         DO_INIT=true ;;
    --set-secrets)  DO_SET_SECRETS=true ;;
    --destroy)      DO_DESTROY=true ;;
    --skip-build)   SKIP_BUILD=true ;;
    *) error "Unknown flag: $arg" ;;
  esac
done

# ─── Config ───────────────────────────────────────────────────────────────────
GCP_PROJECT_ID="${GCP_PROJECT_ID:-}"
[[ -n "$GCP_PROJECT_ID" ]] || error "GCP_PROJECT_ID is not set."

GCP_REGION="${GCP_REGION:-us-central1}"
APP_NAME="${APP_NAME:-fluency-checker-external}"
# Not created by this script — see the GCP deployment plan's Cloud SQL
# provisioning item. Only required once we reach the actual deploy step
# below, not for --init/--set-secrets, so it isn't validated here.
CLOUD_SQL_INSTANCE_CONNECTION_NAME="${CLOUD_SQL_INSTANCE_CONNECTION_NAME:-}"
EXTERNAL_DB_NAME="${EXTERNAL_DB_NAME:-fluency_external}"
EXTERNAL_DB_USER="${EXTERNAL_DB_USER:-postgres}"

AR_REPO="$APP_NAME"
AR_REGISTRY="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/${AR_REPO}"
CLOUD_TASKS_QUEUE="${APP_NAME}-assess"
# GCS bucket names are globally unique and capped at 63 chars for a
# single-label name (no dots) — GCP_PROJECT_ID is already globally unique on
# its own, so it alone is enough to avoid collisions without also folding in
# APP_NAME, which would overflow the limit for long project IDs.
GCS_BUCKET="${GCP_PROJECT_ID}-recordings"
# Service account IDs (the part before @) are capped at 30 chars — APP_NAME
# is too long to safely embed here (e.g. "fluency-checker-external-runtime"
# is 32 chars), so these use their own short, fixed prefix instead.
RUNTIME_SA_ID="flch-runtime"
TASKS_SA_ID="flch-tasks"
RUNTIME_SA="${RUNTIME_SA_ID}@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
TASKS_SA="${TASKS_SA_ID}@${GCP_PROJECT_ID}.iam.gserviceaccount.com"

# ─── Prerequisites ────────────────────────────────────────────────────────────
check_cmd() { command -v "$1" &>/dev/null || error "'$1' not installed. See: $2"; }
check_cmd gcloud "https://cloud.google.com/sdk/docs/install"
check_cmd docker "https://docs.docker.com/get-docker/"
check_cmd pnpm   "https://pnpm.io/installation"

info "Verifying GCP credentials…"
gcloud auth print-access-token &>/dev/null || \
  error "GCP credentials not configured. Run: gcloud auth login"

gcloud config set project "$GCP_PROJECT_ID" &>/dev/null

# ─── One-time setup ───────────────────────────────────────────────────────────
if $DO_INIT; then
  info "Enabling required APIs…"
  gcloud services enable \
    run.googleapis.com \
    artifactregistry.googleapis.com \
    secretmanager.googleapis.com \
    cloudtasks.googleapis.com \
    storage.googleapis.com \
    sqladmin.googleapis.com \
    iam.googleapis.com

  info "Creating Artifact Registry repo (${AR_REPO})…"
  create_if_missing "Artifact Registry repo" \
    gcloud artifacts repositories create "$AR_REPO" \
      --repository-format=docker \
      --location="$GCP_REGION" \
      --description="fluency-checker-api external API images"

  info "Creating Cloud Tasks queue (${CLOUD_TASKS_QUEUE})…"
  create_if_missing "Cloud Tasks queue" \
    gcloud tasks queues create "$CLOUD_TASKS_QUEUE" \
      --location="$GCP_REGION"

  info "Creating GCS bucket (${GCS_BUCKET})…"
  # --uniform-bucket-level-access: IAM-only access control, no legacy
  # per-object ACLs to accidentally misconfigure.
  # --pap (public access prevention, a bare boolean flag — --pap=enforced
  # errors, since this flag takes no value): this bucket holds recordings —
  # candidate/employee data — never publicly readable, even by mistake.
  create_if_missing "GCS bucket" \
    gcloud storage buckets create "gs://${GCS_BUCKET}" \
      --location="$GCP_REGION" \
      --uniform-bucket-level-access \
      --pap

  info "Setting a 2-day lifecycle rule on the bucket (temporary recordings only)…"
  cat > /tmp/gcs-lifecycle.json <<'JSON'
{"rule": [{"action": {"type": "Delete"}, "condition": {"age": 2}}]}
JSON
  gcloud storage buckets update "gs://${GCS_BUCKET}" \
    --lifecycle-file=/tmp/gcs-lifecycle.json
  rm -f /tmp/gcs-lifecycle.json

  # Callers (English Coordinator's browser, or this product's own frontend)
  # PUT the recording file straight to this bucket using the presigned URL
  # from GET /upload-url — a browser enforces CORS on that cross-origin PUT,
  # so the bucket needs a CORS policy or every browser-direct upload fails
  # with an opaque CORS error (curl/Node fetch don't enforce CORS, so this
  # was invisible until a real browser exercised the flow). Wildcard origin
  # is fine here: the real authorization is the presigned URL's signature,
  # not the caller's origin, and it survives callers' dev ports/domains
  # changing without needing this re-run.
  info "Setting a wildcard-origin CORS policy on the bucket (browser uploads)…"
  cat > /tmp/gcs-cors.json <<'JSON'
[{"origin": ["*"], "method": ["PUT", "GET"], "responseHeader": ["Content-Type"], "maxAgeSeconds": 3600}]
JSON
  gcloud storage buckets update "gs://${GCS_BUCKET}" \
    --cors-file=/tmp/gcs-cors.json
  rm -f /tmp/gcs-cors.json

  info "Creating runtime service account (${RUNTIME_SA})…"
  create_if_missing "Runtime service account" \
    gcloud iam service-accounts create "$RUNTIME_SA_ID" \
      --display-name="fluency-checker external API runtime"

  info "Creating Cloud Tasks service account (${TASKS_SA})…"
  create_if_missing "Cloud Tasks service account" \
    gcloud iam service-accounts create "$TASKS_SA_ID" \
      --display-name="fluency-checker external API Cloud Tasks invoker"

  info "Granting the runtime SA least-privilege access…"
  # All bindings below are scoped to the specific bucket/queue/service-account
  # resource, not the project — a compromised runtime SA should only be able
  # to touch this app's own bucket, queue, and secrets, nothing else in the
  # project. (secretmanager.secretAccessor is granted per-secret, inside
  # set_secret() below, since the secrets don't exist yet at --init time.)
  retry_iam "grant runtime SA storage.objectAdmin on the bucket" \
    gcloud storage buckets add-iam-policy-binding "gs://${GCS_BUCKET}" \
      --member="serviceAccount:${RUNTIME_SA}" \
      --role="roles/storage.objectAdmin"
  retry_iam "grant runtime SA cloudtasks.enqueuer on the queue" \
    gcloud tasks queues add-iam-policy-binding "$CLOUD_TASKS_QUEUE" \
      --location="$GCP_REGION" \
      --member="serviceAccount:${RUNTIME_SA}" \
      --role="roles/cloudtasks.enqueuer"
  # Creating a task with an OIDC token attached (the runtime SA does this,
  # binding the Cloud Tasks SA's identity to the task so Cloud Run's
  # requireCloudTasksAuth can verify it) requires "acting as" that service
  # account — scoped to just the Cloud Tasks SA resource, not the project.
  retry_iam "grant runtime SA serviceAccountUser on the Cloud Tasks SA" \
    gcloud iam service-accounts add-iam-policy-binding "$TASKS_SA" \
      --member="serviceAccount:${RUNTIME_SA}" \
      --role="roles/iam.serviceAccountUser"
  # Self-grant only (not a project-wide grant) — lets the runtime SA mint
  # short-lived signed URLs for its own identity via signBlob (needed since
  # Cloud Run has no private key to sign with directly). A project-level
  # serviceAccountTokenCreator grant would let it impersonate ANY service
  # account in the project — a privilege-escalation path this app never needs.
  retry_iam "grant runtime SA a serviceAccountTokenCreator self-grant" \
    gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
      --member="serviceAccount:${RUNTIME_SA}" \
      --role="roles/iam.serviceAccountTokenCreator"
  # cloudsql.client can't be scoped to a single instance the way the bucket/
  # queue bindings above are — gcloud has no per-instance IAM binding command
  # for Cloud SQL, only project-level. It's still a comparatively low-risk
  # role (lets the holder connect to any Cloud SQL instance in the project
  # via the connector, not manage/delete instances), and this project only
  # ever runs the one instance this app owns.
  retry_iam "grant runtime SA cloudsql.client" \
    gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
      --member="serviceAccount:${RUNTIME_SA}" \
      --role="roles/cloudsql.client" --condition=None

  info "Granting Cloud Tasks SA permission to invoke the Cloud Run service…"
  warn "Skipped — the Cloud Run service doesn't exist yet on first --init." \
       "Re-run this block (or grant roles/run.invoker manually) after the first deploy."

  # Cloud SQL instance itself is NOT created here — it's provisioned
  # separately (a real connectivity-model decision, not a default to bake in
  # silently). But once CLOUD_SQL_INSTANCE_CONNECTION_NAME points at an
  # existing instance, creating the app's own database inside it is a safe,
  # idempotent, low-stakes step, same as the bucket/queue above.
  if [[ -n "$CLOUD_SQL_INSTANCE_CONNECTION_NAME" ]]; then
    SQL_INSTANCE_ID="${CLOUD_SQL_INSTANCE_CONNECTION_NAME##*:}"
    info "Creating database (${EXTERNAL_DB_NAME}) on Cloud SQL instance (${SQL_INSTANCE_ID})…"
    create_if_missing "Cloud SQL database" \
      gcloud sql databases create "$EXTERNAL_DB_NAME" \
        --instance="$SQL_INSTANCE_ID"
  else
    warn "CLOUD_SQL_INSTANCE_CONNECTION_NAME not set — skipping database creation." \
         "Set it and re-run --init once the instance exists."
  fi

  success "One-time setup done."
  warn "Next: push secrets with --set-secrets, then run again with no flags to build and deploy."
  exit 0
fi

# ─── Set secrets ──────────────────────────────────────────────────────────────
# Pushes whichever of OPENROUTER_API_KEY / EXTERNAL_JWT_SECRET_CURRENT /
# EXTERNAL_JWT_SECRET_NEXT / EXTERNAL_DB_PASSWORD are set in the local
# environment — not all-or-nothing, so adding or rotating one secret later
# doesn't require re-supplying ones that are already pushed.
if $DO_SET_SECRETS; then
  info "Pushing secrets to Secret Manager…"

  set_secret() {
    local secret_name="${APP_NAME}-${1}"
    local value="$2"

    if gcloud secrets describe "$secret_name" &>/dev/null; then
      echo -n "$value" | gcloud secrets versions add "$secret_name" --data-file=- &>/dev/null
      success "  Updated: ${secret_name}"
    else
      echo -n "$value" | gcloud secrets create "$secret_name" --data-file=- &>/dev/null
      success "  Created: ${secret_name}"
    fi

    # Scoped to this specific secret, not the whole project — the runtime SA
    # only ever needs to read the handful of secrets this app owns.
    retry_iam "grant runtime SA secretAccessor on ${secret_name}" \
      gcloud secrets add-iam-policy-binding "$secret_name" \
        --member="serviceAccount:${RUNTIME_SA}" \
        --role="roles/secretmanager.secretAccessor"
  }

  pushed_any=false
  [[ -n "${OPENROUTER_API_KEY:-}"          ]] && { set_secret "openrouter-key"              "$OPENROUTER_API_KEY";          pushed_any=true; }
  [[ -n "${EXTERNAL_JWT_SECRET_CURRENT:-}" ]] && { set_secret "external-jwt-secret-current"  "$EXTERNAL_JWT_SECRET_CURRENT"; pushed_any=true; }
  [[ -n "${EXTERNAL_JWT_SECRET_NEXT:-}"    ]] && { set_secret "external-jwt-secret-next"     "$EXTERNAL_JWT_SECRET_NEXT";    pushed_any=true; }
  [[ -n "${EXTERNAL_DB_PASSWORD:-}"        ]] && { set_secret "db-password"                  "$EXTERNAL_DB_PASSWORD";        pushed_any=true; }

  $pushed_any || error "No secret env vars set. Set at least one of OPENROUTER_API_KEY, EXTERNAL_JWT_SECRET_CURRENT, EXTERNAL_JWT_SECRET_NEXT, EXTERNAL_DB_PASSWORD."

  success "Secrets pushed."
  $DO_DESTROY || $SKIP_BUILD || exit 0
fi

# ─── Destroy ──────────────────────────────────────────────────────────────────
if $DO_DESTROY; then
  warn "This will delete the Cloud Run service '${APP_NAME}' (region: ${GCP_REGION})."
  warn "The Artifact Registry repo, Cloud SQL instance, GCS bucket, and Cloud Tasks"
  warn "queue are NOT deleted — they hold state/data and need a deliberate teardown."
  read -r -p "Type 'destroy' to confirm: " confirm
  [[ "$confirm" == "destroy" ]] || error "Aborted."
  gcloud run services delete "$APP_NAME" --region="$GCP_REGION" --quiet
  success "Cloud Run service deleted."
  exit 0
fi

[[ -n "$CLOUD_SQL_INSTANCE_CONNECTION_NAME" ]] || error "CLOUD_SQL_INSTANCE_CONNECTION_NAME is not set — required to deploy."

# ─── Build and push the backend-only image ───────────────────────────────────
GIT_SHA=$(git -C "$ROOT_DIR" rev-parse --short HEAD)
IMAGE_TAG="${IMAGE_TAG:-${AR_REGISTRY}/${APP_NAME}:${GIT_SHA}}"
LATEST_TAG="${AR_REGISTRY}/${APP_NAME}:latest"

if ! $SKIP_BUILD; then
  info "Type-checking…"
  (cd "$ROOT_DIR" && pnpm install --frozen-lockfile && pnpm tsc --noEmit)

  info "Authenticating Docker to Artifact Registry…"
  gcloud auth configure-docker "${GCP_REGION}-docker.pkg.dev" --quiet

  info "Building backend-only image (runner-backend target): ${IMAGE_TAG}"
  docker build \
    --platform linux/amd64 \
    --target runner-backend \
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

# ─── Deploy to Cloud Run ──────────────────────────────────────────────────────
# --allow-unauthenticated: English Coordinator authenticates via our own
# requireServiceToken JWT middleware on /api/v1/external/*, not Cloud Run's
# native IAM invoker check — that check is all-or-nothing per service, and
# would also block the public /api/v1/external/health endpoint.
#
# --timeout / --concurrency / --cpu / --memory: starting points, not
# verified against real worst-case ffmpeg+dual-LLM-call runtime yet — see
# the GCP deployment plan's "Cloud Run request timeout/concurrency sizing"
# item (Track B). Do not treat these as final before that's done.
info "Deploying to Cloud Run (service: ${APP_NAME})…"
gcloud run deploy "$APP_NAME" \
  --image="$IMAGE_TAG" \
  --region="$GCP_REGION" \
  --platform=managed \
  --allow-unauthenticated \
  --service-account="$RUNTIME_SA" \
  --min-instances=1 \
  --cpu-boost \
  --cpu=2 \
  --memory=2Gi \
  --concurrency=10 \
  --timeout=600 \
  --set-env-vars="CLOUD_PROVIDER=gcp,GCS_BUCKET=${GCS_BUCKET},GCS_PROJECT_ID=${GCP_PROJECT_ID},CLOUD_TASKS_QUEUE=${CLOUD_TASKS_QUEUE},CLOUD_TASKS_PROJECT_ID=${GCP_PROJECT_ID},CLOUD_TASKS_LOCATION=${GCP_REGION},CLOUD_TASKS_SERVICE_ACCOUNT_EMAIL=${TASKS_SA},CLOUD_SQL_INSTANCE_CONNECTION_NAME=${CLOUD_SQL_INSTANCE_CONNECTION_NAME},EXTERNAL_DB_NAME=${EXTERNAL_DB_NAME},EXTERNAL_DB_USER=${EXTERNAL_DB_USER}" \
  --set-secrets="OPENROUTER_API_KEY=${APP_NAME}-openrouter-key:latest,EXTERNAL_JWT_SECRET_CURRENT=${APP_NAME}-external-jwt-secret-current:latest,EXTERNAL_DB_PASSWORD=${APP_NAME}-db-password:latest" \
  --quiet

SERVICE_URL=$(gcloud run services describe "$APP_NAME" --region="$GCP_REGION" --format='value(status.url)')

# CLOUD_TASKS_INTERNAL_BASE_URL needs the service's own URL, only known after
# the first deploy — set it in a quick follow-up update rather than a second
# full deploy.
info "Setting CLOUD_TASKS_INTERNAL_BASE_URL to the deployed service URL…"
gcloud run services update "$APP_NAME" \
  --region="$GCP_REGION" \
  --update-env-vars="CLOUD_TASKS_INTERNAL_BASE_URL=${SERVICE_URL}" \
  --quiet

info "Granting the Cloud Tasks SA permission to invoke this service…"
gcloud run services add-iam-policy-binding "$APP_NAME" \
  --region="$GCP_REGION" \
  --member="serviceAccount:${TASKS_SA}" \
  --role="roles/run.invoker" \
  --quiet

# ─── Done ────────────────────────────────────────────────────────────────────
success "Deployment complete!"
echo ""
echo -e "  ${GREEN}Service URL:${NC}    ${SERVICE_URL}"
echo -e "  ${GREEN}Image:${NC}          ${IMAGE_TAG}"
echo -e "  ${GREEN}Logs:${NC}           gcloud run services logs read ${APP_NAME} --region=${GCP_REGION}"
echo -e "  ${GREEN}Rotate secrets:${NC} ./infra/gcp/deploy.sh --set-secrets"
echo ""
info "Cloud SQL connectivity: connected via the Cloud SQL connector"
info "(instance: ${CLOUD_SQL_INSTANCE_CONNECTION_NAME}, db: ${EXTERNAL_DB_NAME})."
