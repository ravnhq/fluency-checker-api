import { eq, and, gt, isNull } from 'drizzle-orm'
import { externalDb } from './external-index'
import { externalAssessments, externalUploadIntents } from './external-schema'

type ProcessingStage = 'processing_audio' | 'processing_assessment'

interface InsertExternalAssessment {
  id: string
  externalReferenceId: string | null
  model: string
  pipeline: 'single' | 'dual'
  recordingFileName: string
  hasTranscript: boolean
  objectKey: string
}

export async function insertExternalAssessment(
  data: InsertExternalAssessment,
): Promise<void> {
  const now = new Date().toISOString()
  await externalDb.insert(externalAssessments).values({
    id: data.id,
    externalReferenceId: data.externalReferenceId,
    status: 'queued',
    model: data.model,
    pipeline: data.pipeline,
    recordingFileName: data.recordingFileName,
    hasTranscript: data.hasTranscript,
    objectKey: data.objectKey,
    createdAt: now,
    updatedAt: now,
  })
}

export async function setExternalAssessmentStage(
  id: string,
  status: ProcessingStage,
): Promise<void> {
  await externalDb
    .update(externalAssessments)
    .set({ status, updatedAt: new Date().toISOString() })
    .where(eq(externalAssessments.id, id))
}

export async function completeExternalAssessment(
  id: string,
  resultJson: string,
): Promise<void> {
  await externalDb
    .update(externalAssessments)
    .set({
      status: 'completed',
      resultJson,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(externalAssessments.id, id))
}

export async function failExternalAssessment(
  id: string,
  error: string,
  debugInfo?: string,
): Promise<void> {
  await externalDb
    .update(externalAssessments)
    .set({
      status: 'failed',
      error,
      debugInfo: debugInfo ?? null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(externalAssessments.id, id))
}

export async function getExternalAssessment(
  id: string,
): Promise<typeof externalAssessments.$inferSelect | null> {
  const rows = await externalDb
    .select()
    .from(externalAssessments)
    .where(eq(externalAssessments.id, id))
  return rows.at(0) ?? null
}

// ── Upload Intent CRUD ──────────────────────────────────────────────

interface CreateExternalUploadIntent {
  id: string
  objectKey: string
  contentType: string
  fileSize: number
  externalReferenceId: string | null
  expiresAt: string
}

export async function createExternalUploadIntent(
  data: CreateExternalUploadIntent,
): Promise<void> {
  await externalDb.insert(externalUploadIntents).values({
    id: data.id,
    objectKey: data.objectKey,
    contentType: data.contentType,
    fileSize: data.fileSize,
    externalReferenceId: data.externalReferenceId,
    expiresAt: data.expiresAt,
    createdAt: new Date().toISOString(),
    usedAt: null,
  })
}

/**
 * Marks an upload intent as used and returns its stored metadata.
 * No ownership check — unlike consumeUploadIntent (db/repository.ts), the
 * external route tree has exactly one trusted caller, gated upstream by
 * requireServiceToken, so existence/expiry/unused is all that matters here.
 */
export async function consumeExternalUploadIntent(
  objectKey: string,
): Promise<{ contentType: string; fileSize: number } | null> {
  const now = new Date().toISOString()
  const rows = await externalDb
    .update(externalUploadIntents)
    .set({ usedAt: now })
    .where(
      and(
        eq(externalUploadIntents.objectKey, objectKey),
        gt(externalUploadIntents.expiresAt, now),
        isNull(externalUploadIntents.usedAt),
      ),
    )
    .returning({
      contentType: externalUploadIntents.contentType,
      fileSize: externalUploadIntents.fileSize,
    })
  return rows[0] ?? null
}
