import { defineConfig } from 'vitest/config'
import { config as loadEnv } from 'dotenv'
import { resolve } from 'node:path'

// The `env:` block below only sets literal values on the test process — it
// does not read .env itself, so OPENROUTER_API_KEY must be loaded explicitly.
loadEnv({ path: resolve(import.meta.dirname, '../.env') })

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['evals/**/*.eval.ts'],
    // No globalSetup — evals don't need Docker or a real DB.
    env: {
      // Stub out server env vars that are validated at import-time by env.ts.
      // Evals only need OPENROUTER_API_KEY; R2/DB are never exercised.
      DATABASE_URL: 'postgresql://stub',
      CORS_ORIGIN: 'http://localhost:8081',
      GOOGLE_CLIENT_ID: 'stub',
      GOOGLE_CLIENT_SECRET: 'stub',
      R2_ACCOUNT_ID: 'stub',
      R2_BUCKET: 'stub',
      R2_ACCESS_KEY_ID: 'stub',
      R2_SECRET_ACCESS_KEY: 'stub',
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? '',
    },
    testTimeout: 90_000, // LLM calls can take 30–60 s
    hookTimeout: 30_000,
    poolOptions: {
      forks: { singleFork: true }, // avoid parallel rate-limit hits
    },
  },
})
