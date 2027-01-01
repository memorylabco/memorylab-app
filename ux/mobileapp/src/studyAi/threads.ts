import type { Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, desc, eq, sql } from 'drizzle-orm';

export type ThreadOutline = { id: string; name: string; named: boolean; updatedAt: number };

const updatedAt = sql<number>`coalesce(json_extract(${content.document}, '$.updatedAt'), 0)`;

/** The user's Study AI threads, from the web too, most recently changed first, without their checkpoints. */
export function studyAiThreads(db: Database, userId: string): ThreadOutline[] {
  return db
    .select({ id: content.id, name: sql<unknown>`json_extract(${content.document}, '$.name')`, updatedAt })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.contentType, 'thread'), eq(content.deleted, false)))
    .orderBy(desc(updatedAt))
    .all()
    .map(({ id, name, updatedAt }) =>
      typeof name === 'string' && name.trim()
        ? { id, name, named: name.toLowerCase() !== 'new thread', updatedAt }
        : { id, name: 'Untitled conversation', named: false, updatedAt },
    );
}
