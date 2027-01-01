import type { Checkpoint, ContentDocument, PullResponse, PushRow } from '@memorylab/core';

import { saveAutopilotForNewAccount } from './aiMode';
import { documentsToPush, storePull, storePush, syncCheckpoint } from './content';
import type { Database } from './database';

export type Request = (path: string, init: RequestInit) => Promise<Response>;

export type SyncOptions = {
  // Checked before every write, so a stopped sync leaves storage as it found it.
  stopped?: () => boolean;
  stored?: () => void;
  // The server sends at most 500.
  pullBatchSize?: number;
};

const defaultPullBatchSize = 100;
const pushBatchSize = 50;
// A conflict the phone wins is pushed again at once, with the server's ETag.
const pushRounds = 5;

async function post<T>(request: Request, path: string, body: unknown): Promise<T> {
  const response = await request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} failed with ${response.status}`);
  return response.json();
}

const rowOf = (doc: ContentDocument): PushRow => ({
  newDocumentState: doc,
  // The server reads only the ETag of the copy the phone last saw, and creates the document without one.
  assumedMasterState: typeof doc.serverEtag === 'string' ? { ...doc } : null,
});

async function push(db: Database, userId: string, request: Request, { stopped = () => false, stored }: SyncOptions) {
  for (let round = 0; round < pushRounds; round++) {
    const pending = documentsToPush(db, userId);
    let conflicted = false;
    for (let start = 0; start < pending.length; start += pushBatchSize) {
      const batch = pending.slice(start, start + pushBatchSize);
      const conflicts = await post<ContentDocument[]>(request, '/sync/push', batch.map(rowOf));
      if (stopped()) return;
      storePush(db, userId, batch, conflicts);
      stored?.();
      conflicted ||= conflicts.length > 0;
    }
    if (!conflicted) return;
  }
}

async function pull(
  db: Database,
  userId: string,
  request: Request,
  { stopped = () => false, stored, pullBatchSize = defaultPullBatchSize }: SyncOptions,
) {
  let checkpoint: Checkpoint = syncCheckpoint(db, userId) ?? { token: null };
  const deletedTags = new Set<string>();
  for (;;) {
    const reply = await post<PullResponse>(request, '/sync/pull', { checkpoint, batchSize: pullBatchSize });
    if (stopped()) return;
    const documents = reply.documents ?? [];
    const next = reply.checkpoint ?? checkpoint;
    storePull(db, userId, documents, next, deletedTags);
    stored?.();
    // A page's size says nothing: it can stop short with more to come, or hold a whole push batch.
    if (documents.length === 0 || JSON.stringify(next) === JSON.stringify(checkpoint)) return;
    checkpoint = next;
  }
}

// Reads the first of the account's documents from the start, storing nothing.
async function serverHoldsAny(request: Request) {
  const reply = await post<PullResponse>(request, '/sync/pull', { checkpoint: { token: null }, batchSize: 1 });
  return (reply.documents ?? []).length > 0;
}

/**
 * Pushes the phone's changes, then pulls the server's until it has caught up. A device's first sync of a new account
 * saves it as Autopilot first.
 */
export async function syncContent(db: Database, userId: string, request: Request, options: SyncOptions = {}) {
  const { stopped = () => false } = options;
  // Checked here too, so a later sync reads what to push before it first waits.
  if (syncCheckpoint(db, userId) === undefined) {
    const saved = await saveAutopilotForNewAccount(db, userId, () => serverHoldsAny(request), stopped);
    if (saved) options.stored?.();
    if (stopped()) return;
  }
  await push(db, userId, request, options);
  if (stopped()) return;
  await pull(db, userId, request, options);
}
