import { and, asc, eq } from 'drizzle-orm';

import { getDocument, updateDocument } from './content';
import type { Database } from './database';
import { agentCheckpoints as checkpoints, agentCheckpointWrites as pendingWrites } from './schema';

/** The Study AI's last checkpoint in one of a thread's subgraphs. */
export type AgentCheckpoint = {
  threadId: string;
  namespace: string;
  checkpointId: string;
  checkpoint: string;
  metadata: string;
};

/** A write a step of the Study AI made after a checkpoint, kept until the next one. */
export type AgentCheckpointWrite = {
  threadId: string;
  checkpointId: string;
  taskId: string;
  idx: number;
  channel: string;
  type: string;
  value: string;
};

/** The fields a thread document holds its own checkpoint in, which sync with it. */
export type ThreadCheckpoint = { checkpointId: string; checkpoint: string; checkpointMetadata: string };

export function agentCheckpoint(
  db: Database,
  userId: string,
  threadId: string,
  namespace: string,
): AgentCheckpoint | undefined {
  return db
    .select({
      threadId: checkpoints.threadId,
      namespace: checkpoints.namespace,
      checkpointId: checkpoints.checkpointId,
      checkpoint: checkpoints.checkpoint,
      metadata: checkpoints.metadata,
    })
    .from(checkpoints)
    .where(
      and(
        eq(checkpoints.userId, userId),
        eq(checkpoints.threadId, threadId),
        eq(checkpoints.namespace, namespace),
      ),
    )
    .get();
}

export function saveAgentCheckpoint(db: Database, userId: string, row: AgentCheckpoint): void {
  const values = { ...row, userId };
  db.insert(checkpoints)
    .values(values)
    .onConflictDoUpdate({
      target: [checkpoints.userId, checkpoints.threadId, checkpoints.namespace],
      set: values,
    })
    .run();
}

export function agentCheckpointWrites(
  db: Database,
  userId: string,
  threadId: string,
  checkpointId: string,
): AgentCheckpointWrite[] {
  return db
    .select({
      threadId: pendingWrites.threadId,
      checkpointId: pendingWrites.checkpointId,
      taskId: pendingWrites.taskId,
      idx: pendingWrites.idx,
      channel: pendingWrites.channel,
      type: pendingWrites.type,
      value: pendingWrites.value,
    })
    .from(pendingWrites)
    .where(
      and(
        eq(pendingWrites.userId, userId),
        eq(pendingWrites.threadId, threadId),
        eq(pendingWrites.checkpointId, checkpointId),
      ),
    )
    .orderBy(asc(pendingWrites.taskId), asc(pendingWrites.idx))
    .all();
}

export function saveAgentCheckpointWrites(db: Database, userId: string, rows: AgentCheckpointWrite[]): void {
  db.transaction((tx) => {
    for (const row of rows) {
      const values = { ...row, userId };
      tx.insert(pendingWrites)
        .values(values)
        .onConflictDoUpdate({
          target: [
            pendingWrites.userId,
            pendingWrites.threadId,
            pendingWrites.checkpointId,
            pendingWrites.taskId,
            pendingWrites.idx,
          ],
          set: values,
        })
        .run();
    }
  });
}

export function deleteAgentThread(db: Database, userId: string, threadId: string): void {
  db.transaction((tx) => {
    tx.delete(checkpoints)
      .where(and(eq(checkpoints.userId, userId), eq(checkpoints.threadId, threadId)))
      .run();
    tx.delete(pendingWrites)
      .where(and(eq(pendingWrites.userId, userId), eq(pendingWrites.threadId, threadId)))
      .run();
  });
}

export function saveThreadCheckpoint(db: Database, userId: string, threadId: string, saved: ThreadCheckpoint): void {
  if (getDocument(db, userId, threadId)?.contentType !== 'thread') throw new Error(`Thread ${threadId} not found`);
  updateDocument(db, userId, threadId, saved);
}
