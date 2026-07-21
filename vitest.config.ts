import { defineConfig } from 'vitest/config'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
    globalSetup: './src/server/test/global-setup.ts',
    env: {
      DATABASE_URL:
        'postgresql://postgres:postgres@localhost:5434/fluency_test',
    },
    poolOptions: {
      forks: { singleFork: true },
    },
  },
})
