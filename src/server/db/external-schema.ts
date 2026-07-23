import { pgTable, text, boolean, integer } from 'drizzle-orm/pg-core'

// ── External API (English Coordinator) ──────────────────────────────────────
// Deployed to its own Cloud SQL database, independent of drizzle/schema.ts —
// no FK to `users`, since callers are authenticated via a shared service
// token, not a local account, and there is no local identity to attach to.

export const externalAssessments = pgTable('external_assessments', {
  id: text('id').primaryKey(),
  externalReferenceId: text('external_reference_id'), // opaque caller-supplied correlation id
  status: text('status', {
    enum: [
      'queued',
      'processing_audio',
      'processing_assessment',
      'completed',
      'failed',
    ],
  }).notNull(),
  model: text('model').notNull(),
  pipeline: text('pipeline', { enum: ['single', 'dual'] }).notNull(),
  recordingFileName: text('recording_file_name').notNull(),
  hasTranscript: boolean('has_transcript').notNull(),
  objectKey: text('object_key'),
  resultJson: text('result_json'),
  error: text('error'),
  // Internal-only — never returned by GET /assessments/:id (that handler
  // whitelists exactly jobId/status/result/error). Holds the raw failure
  // detail (message, finishReason, token usage, retry attempt) that `error`
  // deliberately doesn't expose to callers, so a real incident is queryable
  // straight from this table instead of digging through Cloud Run logs
  // (which only keep ~30 days and aren't indexed by job).
  debugInfo: text('debug_info'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const externalUploadIntents = pgTable('external_upload_intents', {
  id: text('id').primaryKey(),
  objectKey: text('object_key').notNull().unique(),
  contentType: text('content_type').notNull(),
  fileSize: integer('file_size').notNull(),
  externalReferenceId: text('external_reference_id'),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
  usedAt: text('used_at'),
})
