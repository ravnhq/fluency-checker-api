import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

export const assessments = sqliteTable('assessments', {
  id: text('id').primaryKey(),
  candidateName: text('candidate_name').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  status: text('status', {
    enum: ['processing', 'completed', 'failed'],
  }).notNull(),
  createdAt: text('created_at').notNull(),
  recordingFileName: text('recording_file_name').notNull(),
  hasTranscript: integer('has_transcript', { mode: 'boolean' }).notNull(),
  resultJson: text('result_json'),
  error: text('error'),
  sourceType: text('source_type').notNull().default('upload'),
})

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
})
