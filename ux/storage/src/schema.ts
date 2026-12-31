import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { Checkpoint, ContentDocument } from '@memorylab/core';

export const syncCheckpoints = sqliteTable('sync_checkpoints', {
  userId: text('user_id').primaryKey(),
  checkpoint: text('checkpoint', { mode: 'json' }).$type<Checkpoint>().notNull(),
});

// Every column but `document` is a copy of a field in it, kept for the queries.
export const content = sqliteTable(
  'content',
  {
    userId: text('user_id').notNull(),
    id: text('id').notNull(),
    document: text('document', { mode: 'json' }).$type<ContentDocument>().notNull(),
    contentType: text('content_type').notNull(),
    deleted: integer('deleted', { mode: 'boolean' }).notNull(),
    archived: integer('archived', { mode: 'boolean' }).notNull(),
    topicId: text('topic_id'),
    nextReviewDate: text('next_review_date'),
    titleLower: text('title_lower').notNull(),
    contentLower: text('content_lower').notNull(),
    pendingPush: integer('pending_push', { mode: 'boolean' }).notNull(),
    // Null in rows stored before search read them as it does now, until the database is opened.
    frontLower: text('front_lower'),
    backLower: text('back_lower'),
    clozeLower: text('cloze_lower'),
    // Each tag after a #, one to a line.
    tagsLower: text('tags_lower'),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('content_by_type').on(table.userId, table.contentType),
    index('content_by_topic').on(table.userId, table.topicId),
    index('content_by_review').on(table.userId, table.nextReviewDate),
    // Covers the counts, which would otherwise read every document to reach the columns after it.
    index('content_counts').on(
      table.userId,
      table.contentType,
      table.deleted,
      table.archived,
      table.topicId,
      table.nextReviewDate,
    ),
    index('content_by_push').on(table.userId, table.pendingPush),
  ],
);

// The Study AI's state between steps stays in the browser that ran it: sync reads only `content` and `sync_checkpoints`.
export const agentCheckpoints = sqliteTable(
  'agent_checkpoints',
  {
    userId: text('user_id').notNull(),
    threadId: text('thread_id').notNull(),
    namespace: text('namespace').notNull(),
    checkpointId: text('checkpoint_id').notNull(),
    checkpoint: text('checkpoint').notNull(),
    metadata: text('metadata').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.threadId, table.namespace] })],
);

export const agentCheckpointWrites = sqliteTable(
  'agent_checkpoint_writes',
  {
    userId: text('user_id').notNull(),
    threadId: text('thread_id').notNull(),
    checkpointId: text('checkpoint_id').notNull(),
    taskId: text('task_id').notNull(),
    idx: integer('idx').notNull(),
    channel: text('channel').notNull(),
    type: text('type').notNull(),
    value: text('value').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.threadId, table.checkpointId, table.taskId, table.idx] })],
);

// SQLite leaves a deleted row's text in the database's file. This holds a row from each removal of an account until the
// file has been written afresh.
export const unclearedRemovals = sqliteTable('uncleared_removals', { at: integer('at').notNull() });
