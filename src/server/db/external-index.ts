import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as externalSchema from './external-schema'
import { getExternalPoolConfig } from './external-pool-config'

const pool = new Pool(await getExternalPoolConfig())

export const externalDb = drizzle(pool, { schema: externalSchema })
