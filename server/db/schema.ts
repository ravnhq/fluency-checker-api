import { pgTable, text, boolean } from 'drizzle-orm/pg-core'

export const assessments = pgTable('assessments', {
  id: text('id').primaryKey(),
  candidateName: text('candidate_name').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  status: text('status', {
    enum: ['processing', 'completed', 'failed'],
  }).notNull(),
  createdAt: text('created_at').notNull(),
  recordingFileName: text('recording_file_name').notNull(),
  hasTranscript: boolean('has_transcript').notNull(),
  resultJson: text('result_json'),
  error: text('error'),
  sourceType: text('source_type').notNull().default('upload'),
})

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
})
