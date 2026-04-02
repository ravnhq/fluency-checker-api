import {
  pgTable,
  text,
  boolean,
  primaryKey,
  integer,
} from 'drizzle-orm/pg-core'

export const users = pgTable('users', {
  id: text('id').primaryKey(), // Google sub claim
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: text('created_at').notNull(),
})

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(), // crypto.randomUUID()
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at').notNull(), // ISO-8601, 30-day absolute
  createdAt: text('created_at').notNull(),
})

export const assessments = pgTable('assessments', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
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
  recordingR2Key: text('recording_r2_key'),
})

export const uploadIntents = pgTable('upload_intents', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  objectKey: text('object_key').notNull().unique(),
  contentType: text('content_type').notNull(),
  fileSize: integer('file_size').notNull(),
  expiresAt: text('expires_at').notNull(), // ISO-8601
  createdAt: text('created_at').notNull(),
  usedAt: text('used_at'), // NULL until /assess consumes it
})

export const settings = pgTable(
  'settings',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    key: text('key').notNull(),
    value: text('value').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
)
