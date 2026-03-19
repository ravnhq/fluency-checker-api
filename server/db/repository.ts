import { eq, like, desc, sql, inArray, and } from 'drizzle-orm'
import { db } from './index'
import { assessments, settings } from './schema'
import type {
  Assessment,
  AssessmentResult,
} from '../../src/features/assessments/types'

interface InsertAssessment {
  id: string
  candidateName: string
  provider: string
  model: string
  recordingFileName: string
  hasTranscript: boolean
  sourceType?: string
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
    candidateName: data.candidateName,
    provider: data.provider,
    model: data.model,
    status: 'processing',
    createdAt: new Date().toISOString(),
    recordingFileName: data.recordingFileName,
    hasTranscript: data.hasTranscript,
    sourceType: data.sourceType ?? 'upload',
  })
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

export async function failAssessment(
  id: string,
  error: string,
): Promise<void> {
  await db
    .update(assessments)
    .set({ status: 'failed', error })
    .where(eq(assessments.id, id))
}

export async function listAssessments(filters: ListFilters = {}): Promise<{
  data: Assessment[]
  total: number
}> {
  const { limit = 50, offset = 0, status, candidateName } = filters

  const conditions = []
  if (status)
    conditions.push(
      eq(assessments.status, status as 'processing' | 'completed' | 'failed'),
    )
  if (candidateName)
    conditions.push(like(assessments.candidateName, `%${candidateName}%`))

  const where =
    conditions.length === 0
      ? undefined
      : conditions.length === 1
        ? conditions[0]
        : and(...conditions)

  let query = db.select().from(assessments).$dynamic()
  if (where) query = query.where(where)
  const rows = await query
    .orderBy(desc(assessments.createdAt))
    .limit(limit)
    .offset(offset)

  let countQuery = db
    .select({ count: sql<number>`count(*)::int` })
    .from(assessments)
    .$dynamic()
  if (where) countQuery = countQuery.where(where)
  const [{ count }] = await countQuery

  return { data: rows.map(rowToAssessment), total: count }
}

export async function getAssessment(id: string): Promise<Assessment | null> {
  const [row] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.id, id))
  return row ? rowToAssessment(row) : null
}

export async function deleteAssessment(id: string): Promise<boolean> {
  const deleted = await db
    .delete(assessments)
    .where(eq(assessments.id, id))
    .returning({ id: assessments.id })
  return deleted.length > 0
}

// ── Settings CRUD ───────────────────────────────────────────────────

export async function getSetting(key: string): Promise<string | null> {
  const [row] = await db
    .select()
    .from(settings)
    .where(eq(settings.key, key))
  return row?.value ?? null
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date().toISOString() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date().toISOString() },
    })
}

export async function getSettings(
  keys: string[],
): Promise<Record<string, string | null>> {
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, keys))

  const map: Record<string, string | null> = {}
  for (const k of keys) map[k] = null
  for (const row of rows) map[row.key] = row.value
  return map
}

export async function deleteSetting(key: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key))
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
