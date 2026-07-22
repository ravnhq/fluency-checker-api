import 'dotenv/config'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { getExternalPoolConfig, closeExternalConnector } from './external-pool-config'

async function main() {
  const pool = new Pool(await getExternalPoolConfig())

  const db = drizzle(pool)
  console.log('[external-migrate] Running database migrations…')
  await migrate(db, { migrationsFolder: 'drizzle-external' })
  console.log('[external-migrate] Done.')
  await pool.end()
  closeExternalConnector()
}

main().catch((err) => {
  console.error('[external-migrate] Error:', err)
  process.exit(1)
})
