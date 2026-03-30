import { execSync } from 'node:child_process'
import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'

const TEST_DB_URL =
  'postgresql://postgres:postgres@localhost:5432/fluency_test'
const ADMIN_DB_URL =
  'postgresql://postgres:postgres@localhost:5432/postgres'

async function waitForPostgres(maxMs = 15_000): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < maxMs) {
    try {
      const client = new pg.Client(ADMIN_DB_URL)
      await client.connect()
      await client.end()
      return
    } catch {
      await new Promise((r) => setTimeout(r, 500))
    }
  }
  throw new Error('Postgres did not become ready in time')
}

export async function setup() {
  execSync('docker compose up -d', { stdio: 'inherit' })
  await waitForPostgres()

  const admin = new pg.Client(ADMIN_DB_URL)
  await admin.connect()
  await admin
    .query('CREATE DATABASE fluency_test')
    .catch(() => {}) // already exists — fine
  await admin.end()

  const pool = new pg.Pool({ connectionString: TEST_DB_URL })
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' })
  await pool.end()
}

export async function teardown() {
  // keep DB between runs for speed
}
