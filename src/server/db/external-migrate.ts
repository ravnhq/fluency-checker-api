import 'dotenv/config'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { resolveSsl } from './ssl'

async function main() {
  const url = process.env.EXTERNAL_DATABASE_URL!

  const pool = new Pool({
    connectionString: url,
    ssl: resolveSsl(url),
  })

  const db = drizzle(pool)
  console.log('[external-migrate] Running database migrations…')
  await migrate(db, { migrationsFolder: 'drizzle-external' })
  console.log('[external-migrate] Done.')
  await pool.end()
}

main().catch((err) => {
  console.error('[external-migrate] Error:', err)
  process.exit(1)
})
