import type { Checkpoint, ContentDocument, PullResponse, PushRow } from '@memorylab/core';

import { madeHere, saveAutopilotForNewAccount } from './aiMode';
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

async function push(
  db: Database,
  userId: string,
  request: Request,
  { stopped = () => false, stored }: SyncOptions,
  only?: (doc: ContentDocument) => boolean,
) {
  for (let round = 0; round < pushRounds; round++) {
    const pending = documentsToPush(db, userId).filter((doc) => !only || only(doc));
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

/** Returns whether the pull caught up, handing each page to `received`. */
async function pull(
  db: Database,
  userId: string,
  request: Request,
  { stopped = () => false, stored, pullBatchSize = defaultPullBatchSize }: SyncOptions,
  received?: (documents: ContentDocument[]) => void,
): Promise<boolean> {
  let checkpoint: Checkpoint = syncCheckpoint(db, userId) ?? { token: null };
  for (;;) {
    const reply = await post<PullResponse>(request, '/sync/pull', { checkpoint, batchSize: pullBatchSize });
    if (stopped()) return false;
    const documents = reply.documents ?? [];
    const next = reply.checkpoint ?? checkpoint;
    storePull(db, userId, documents, next);
    stored?.();
    received?.(documents);
    // A page's size says nothing: it can stop short with more to come, or hold a whole push batch.
    if (documents.length === 0 || JSON.stringify(next) === JSON.stringify(checkpoint)) return true;
    checkpoint = next;
  }
}

/**
 * Pushes the phone's changes, then pulls the server's until it has caught up. A device's first sync of a new account
 * saves it as Autopilot, and sends that at once.
 */
export async function syncContent(db: Database, userId: string, request: Request, options: SyncOptions = {}) {
  const made = syncCheckpoint(db, userId) === undefined ? madeHere(db, userId) : undefined;
  await push(db, userId, request, options);
  if (options.stopped?.()) return;
  const pulled: ContentDocument[] = [];
  const caughtUp = await pull(db, userId, request, options, made && ((documents) => pulled.push(...documents)));
  if (!made || !caughtUp || options.stopped?.()) return;
  const saved = saveAutopilotForNewAccount(db, userId, made, pulled);
  if (!saved) return;
  options.stored?.();
  await push(db, userId, request, options, (doc) => doc.id === saved.id);
  if (options.stopped?.()) return;
  // The device holds no ETag for what it pushed until it pulls it back.
  await pull(db, userId, request, options);
}
