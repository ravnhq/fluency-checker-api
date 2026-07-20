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
