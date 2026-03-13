import { eq, like, desc, sql, inArray } from 'drizzle-orm'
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

export function insertAssessment(data: InsertAssessment) {
  db.insert(assessments)
    .values({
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
    .run()
}

export function completeAssessment(id: string, resultJson: string) {
  db.update(assessments)
    .set({ status: 'completed', resultJson })
    .where(eq(assessments.id, id))
    .run()
}

export function failAssessment(id: string, error: string) {
  db.update(assessments)
    .set({ status: 'failed', error })
    .where(eq(assessments.id, id))
    .run()
}

export function listAssessments(filters: ListFilters = {}): {
  data: Assessment[]
  total: number
} {
  const { limit = 50, offset = 0, status, candidateName } = filters

  let query = db.select().from(assessments).$dynamic()

  const conditions = []
  if (status)
    conditions.push(
      eq(assessments.status, status as 'processing' | 'completed' | 'failed'),
    )
  if (candidateName)
    conditions.push(like(assessments.candidateName, `%${candidateName}%`))

  if (conditions.length === 1) {
    query = query.where(conditions[0])
  } else if (conditions.length > 1) {
    query = query.where(
      sql`${conditions.map((c) => sql`(${c})`).reduce((a, b) => sql`${a} AND ${b}`)}`,
    )
  }

  const rows = query
    .orderBy(desc(assessments.createdAt))
    .limit(limit)
    .offset(offset)
    .all()

  // Count total
  let countQuery = db
    .select({ count: sql<number>`count(*)` })
    .from(assessments)
    .$dynamic()
  if (conditions.length === 1) {
    countQuery = countQuery.where(conditions[0])
  } else if (conditions.length > 1) {
    countQuery = countQuery.where(
      sql`${conditions.map((c) => sql`(${c})`).reduce((a, b) => sql`${a} AND ${b}`)}`,
    )
  }
  const total = countQuery.get()?.count ?? 0

  return { data: rows.map(rowToAssessment), total }
}

export function getAssessment(id: string): Assessment | null {
  const row = db.select().from(assessments).where(eq(assessments.id, id)).get()
  return row ? rowToAssessment(row) : null
}

export function deleteAssessment(id: string): boolean {
  const result = db.delete(assessments).where(eq(assessments.id, id)).run()
  return result.changes > 0
}

// ── Settings CRUD ───────────────────────────────────────────────────

export function getSetting(key: string): string | null {
  const row = db.select().from(settings).where(eq(settings.key, key)).get()
  return row?.value ?? null
}

export function setSetting(key: string, value: string): void {
  db.insert(settings)
    .values({ key, value, updatedAt: new Date().toISOString() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date().toISOString() },
    })
    .run()
}

export function getSettings(keys: string[]): Record<string, string | null> {
  const rows = db
    .select()
    .from(settings)
    .where(inArray(settings.key, keys))
    .all()

  const map: Record<string, string | null> = {}
  for (const k of keys) map[k] = null
  for (const row of rows) map[row.key] = row.value
  return map
}

export function deleteSetting(key: string): void {
  db.delete(settings).where(eq(settings.key, key)).run()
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
