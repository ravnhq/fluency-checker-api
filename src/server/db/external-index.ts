import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as externalSchema from './external-schema'

const url = process.env.EXTERNAL_DATABASE_URL!
const isLocal = url.includes('localhost') || url.includes('127.0.0.1')

const pool = new Pool({
  connectionString: url,
  // Cloud SQL requires SSL; local docker-compose does not.
  ssl: isLocal ? false : { rejectUnauthorized: false },
})

export const externalDb = drizzle(pool, { schema: externalSchema })
