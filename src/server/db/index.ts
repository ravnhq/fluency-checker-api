import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from './schema'
import { resolveSsl } from './ssl'

type Db = ReturnType<typeof drizzle<typeof schema>>

let instance: Db | undefined

// Lazy — the GCP/external-API deployment has no DATABASE_URL at all (it has
// its own separate external DB instead) but still imports this module
// transitively via services/assessment.ts, which is shared with the
// interactive product. Constructing the pool eagerly at import time would
// crash that deployment even though it never actually touches `db`.
function getDb(): Db {
  if (!instance) {
    const url = process.env.DATABASE_URL
    if (!url) {
      throw new Error(
        'DATABASE_URL is not set — the interactive product database was accessed without it configured.',
      )
    }
    const pool = new Pool({ connectionString: url, ssl: resolveSsl(url) })
    instance = drizzle(pool, { schema })
  }
  return instance
}

export const db: Db = new Proxy({} as Db, {
  get(_target, prop, receiver) {
    return Reflect.get(getDb(), prop, receiver)
  },
})
