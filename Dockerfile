# ─── Stage 1: install production dependencies ────────────────────────────────
FROM node:20-slim AS deps

RUN npm install -g pnpm

WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ─── Stage 2: runtime ────────────────────────────────────────────────────────
FROM node:20-slim AS runner

# libgomp1 — required by the ffmpeg-static pre-compiled binary
# python3  — used in docker-entrypoint.sh to parse Secret Manager JSON
# curl     — used in docker-entrypoint.sh to call the GCP metadata server
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    python3 \
    curl \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm tsx

WORKDIR /app

# Copy production node_modules from deps stage
COPY --from=deps /app/node_modules ./node_modules

# Copy server source + migration assets
COPY server/      ./server/
COPY drizzle/     ./drizzle/
COPY drizzle.config.ts tsconfig.json package.json ./

# Copy the src/ files imported by the server at runtime
COPY src/lib/format.ts          ./src/lib/format.ts
COPY src/lib/model-config.ts    ./src/lib/model-config.ts
COPY src/features/assessments/types.ts ./src/features/assessments/types.ts

# Verify the ffmpeg-static binary is present and executable at build time
RUN node -e "const p = require('ffmpeg-static'); if (!p) throw new Error('ffmpeg-static path is null'); require('fs').accessSync(p, require('fs').constants.X_OK); console.log('ffmpeg-static ok:', p)"

EXPOSE 8082

COPY scripts/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

ENTRYPOINT ["/docker-entrypoint.sh"]
