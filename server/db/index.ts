import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import * as schema from './schema'

const DB_PATH = 'data/assessments.db'

// Ensure data directory exists
mkdirSync(dirname(DB_PATH), { recursive: true })

const sqlite = new Database(DB_PATH)
sqlite.pragma('journal_mode = WAL')

export const db = drizzle(sqlite, { schema })

/** Run migrations on startup */
export function initDB() {
  migrate(db, { migrationsFolder: 'drizzle' })
  console.log('[db] SQLite initialized at', DB_PATH)
}
