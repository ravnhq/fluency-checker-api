import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as externalSchema from './external-schema'
import { resolveSsl } from './ssl'

const url = process.env.EXTERNAL_DATABASE_URL!

const pool = new Pool({
  connectionString: url,
  ssl: resolveSsl(url),
})

export const externalDb = drizzle(pool, { schema: externalSchema })
