import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './src/server/db/external-schema.ts',
  out: './drizzle-external',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.EXTERNAL_DATABASE_URL!,
  },
})
