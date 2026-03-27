import { eq, like, desc, sql, inArray, and } from 'drizzle-orm'
import { db } from './index'
import { assessments, settings } from './schema'
import type {
  Assessment,
  AssessmentResult,
} from '../../frontend/features/assessments/types'

interface InsertAssessment {
  id: string
  userId: string
  candidateName: string
  provider: string
  model: string
  recordingFileName: string
  hasTranscript: boolean
  sourceType?: string
  recordingR2Key?: string
}

interface ListFilters {
  limit?: number
  offset?: number
  status?: string
  candidateName?: string
}

export async function insertAssessment(data: InsertAssessment): Promise<void> {
  await db.insert(assessments).values({
    id: data.id,
    userId: data.userId,
    candidateName: data.candidateName,
    provider: data.provider,
    model: data.model,
    status: 'processing',
    createdAt: new Date().toISOString(),
    recordingFileName: data.recordingFileName,
    hasTranscript: data.hasTranscript,
    sourceType: data.sourceType ?? 'upload',
    recordingR2Key: data.recordingR2Key ?? null,
  })
}

export async function setAssessmentR2Key(
  id: string,
  recordingR2Key: string,
): Promise<void> {
  await db
    .update(assessments)
    .set({ recordingR2Key })
    .where(eq(assessments.id, id))
}

export async function completeAssessment(
  id: string,
  resultJson: string,
): Promise<void> {
  await db
    .update(assessments)
    .set({ status: 'completed', resultJson })
    .where(eq(assessments.id, id))
}

export async function failAssessment(id: string, error: string): Promise<void> {
  await db
    .update(assessments)
    .set({ status: 'failed', error })
    .where(eq(assessments.id, id))
}

export async function listAssessments(
  filters: ListFilters = {},
  userId: string,
): Promise<{
  data: Assessment[]
  total: number
}> {
  const { limit = 50, offset = 0, status, candidateName } = filters

  const conditions = [eq(assessments.userId, userId)]
  if (status)
    conditions.push(
      eq(assessments.status, status as 'processing' | 'completed' | 'failed'),
    )
  if (candidateName)
    conditions.push(like(assessments.candidateName, `%${candidateName}%`))

  const where = and(...conditions)

  let query = db.select().from(assessments).$dynamic()
  query = query.where(where)
  const rows = await query
    .orderBy(desc(assessments.createdAt))
    .limit(limit)
    .offset(offset)

  let countQuery = db
    .select({ count: sql<number>`count(*)::int` })
    .from(assessments)
    .$dynamic()
  countQuery = countQuery.where(where)
  const [{ count }] = await countQuery

  return { data: rows.map(rowToAssessment), total: count }
}

export async function getAssessment(
  id: string,
  userId: string,
): Promise<Assessment | null> {
  const [row] = await db
    .select()
    .from(assessments)
    .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
  return row ? rowToAssessment(row) : null
}

export async function deleteAssessment(
  id: string,
  userId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(assessments)
    .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
    .returning({ id: assessments.id })
  return deleted.length > 0
}

// ── Settings CRUD ───────────────────────────────────────────────────

export async function getSetting(
  key: string,
  userId: string,
): Promise<string | null> {
  const [row] = await db
    .select()
    .from(settings)
    .where(and(eq(settings.userId, userId), eq(settings.key, key)))
  return row?.value ?? null
}

export async function setSetting(
  key: string,
  value: string,
  userId: string,
): Promise<void> {
  await db
    .insert(settings)
    .values({ userId, key, value, updatedAt: new Date().toISOString() })
    .onConflictDoUpdate({
      target: [settings.userId, settings.key],
      set: { value, updatedAt: new Date().toISOString() },
    })
}

export async function getSettings(
  keys: string[],
  userId: string,
): Promise<Record<string, string | null>> {
  const rows = await db
    .select()
    .from(settings)
    .where(and(inArray(settings.key, keys), eq(settings.userId, userId)))

  const map: Record<string, string | null> = {}
  for (const k of keys) map[k] = null
  for (const row of rows) map[row.key] = row.value
  return map
}

export async function deleteSetting(
  key: string,
  userId: string,
): Promise<void> {
  await db
    .delete(settings)
    .where(and(eq(settings.userId, userId), eq(settings.key, key)))
}

// ── Assessment helpers ──────────────────────────────────────────────

function rowToAssessment(row: typeof assessments.$inferSelect): Assessment {
  return {
    id: row.id,
    candidateName: row.candidateName,
    provider: row.provider,
    model: row.model,
    status: row.status,
    createdAt: row.createdAt,
    recording: {
      fileName: row.recordingFileName,
      hasTranscript: row.hasTranscript,
    },
    result: row.resultJson
      ? (JSON.parse(row.resultJson) as AssessmentResult)
      : null,
    error: row.error ?? undefined,
  }
}
