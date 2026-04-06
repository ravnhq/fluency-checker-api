import { db } from '../db/index'
import {
  settings,
  assessments,
  sessions,
  users,
  uploadIntents,
} from '../db/schema'

export const TEST_USER = {
  id: 'test-user-1',
  email: 'test@example.com',
  name: 'Test User',
  avatarUrl: null as string | null,
  createdAt: new Date().toISOString(),
}

/** Truncate all tables in FK-safe order between tests */
export async function cleanDb() {
  await db.delete(settings)
  await db.delete(uploadIntents)
  await db.delete(assessments)
  await db.delete(sessions)
  await db.delete(users)
}

/** Insert a minimal user row and return it */
export async function seedUser(
  overrides?: Partial<typeof TEST_USER>,
): Promise<typeof TEST_USER> {
  const user = { ...TEST_USER, ...overrides }
  await db.insert(users).values(user).onConflictDoNothing()
  return user
}
