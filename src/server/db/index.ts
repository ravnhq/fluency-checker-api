import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from './schema'
import { resolveSsl } from './ssl'

const url = process.env.DATABASE_URL!

const pool = new Pool({
  connectionString: url,
  ssl: resolveSsl(url),
})

export const db = drizzle(pool, { schema })
