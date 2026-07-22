# ─── Stage 1: install ALL dependencies (needed for build) ─────────────────────
FROM node:20-slim AS deps

RUN npm install -g pnpm

WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# ─── Stage 2: build frontend ──────────────────────────────────────────────────
FROM deps AS build

COPY . .
RUN pnpm build

# ─── Stage 3: production dependencies only ─────────────────────────────────────
FROM node:20-slim AS prod-deps

RUN npm install -g pnpm

WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ─── Stage 4: runtime base — everything except the frontend dist/ ─────────────
# Shared by both runner targets below. `runner` (the default, last stage —
# `docker build .` with no --target) adds the built frontend for the
# interactive product's own deployment (AWS). `runner-backend` skips it
# entirely, for the GCP/external-API deployment, which never serves a
# frontend — build it with `docker build --target runner-backend .` (or via
# docker-compose.yml's `api` service, which pins this target).
FROM node:20-slim AS runner-base

# libgomp1 — required by the ffmpeg-static pre-compiled binary
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm

WORKDIR /app

# Copy production node_modules from prod-deps stage
COPY --from=prod-deps /app/node_modules ./node_modules

# Copy server source + migration assets (both migration histories — drizzle/
# for the interactive product's own DATABASE_URL, drizzle-external/ for the
# external API's EXTERNAL_DATABASE_URL/Cloud SQL — since runner-backend only
# ever runs the latter but shares this base stage with runner)
COPY src/server/  ./src/server/
COPY drizzle/     ./drizzle/
COPY drizzle-external/ ./drizzle-external/
COPY drizzle.config.ts tsconfig.json package.json ./

# Copy the frontend files imported by the server at runtime
COPY src/frontend/lib/format.ts              ./src/frontend/lib/format.ts
COPY src/frontend/lib/model-config.ts        ./src/frontend/lib/model-config.ts
COPY src/frontend/features/assessments/types.ts ./src/frontend/features/assessments/types.ts

# Verify the ffmpeg-static binary is present and executable at build time
RUN node -e "const p = require('ffmpeg-static'); if (!p) throw new Error('ffmpeg-static path is null'); require('fs').accessSync(p, require('fs').constants.X_OK); console.log('ffmpeg-static ok:', p)"

ENV NODE_ENV=production
EXPOSE 8082

COPY scripts/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

ENTRYPOINT ["/docker-entrypoint.sh"]

# ─── Stage 5a: backend-only runner (GCP/external API) ──────────────────────────
FROM runner-base AS runner-backend

# ─── Stage 5b: full runner (default — interactive product, AWS) ───────────────
FROM runner-base AS runner

COPY --from=build /app/dist ./dist
