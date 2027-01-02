import type { Checkpoint, ContentDocument, PullResponse } from '@memorylab/core';
import { keeping, laterThanHeld, type Held } from 'webapp-v2/src/v1Leftovers/keeping';
import { eraseV1Content } from 'webapp-v2/src/v1Leftovers/v1Database';
import { isOffered } from 'webapp-v2/src/v1Leftovers/words';
import { ask, push } from '../saving/contentApi';
import { forgetOldSession, leftFor, notesIn, type Kind } from './left';

const pullBatchSize = 500;
const pushBatchSize = 50;
const pushRounds = 5;

/** The account's documents as the server has them, deleted ones too. */
async function pullAll(account: string): Promise<Map<string, ContentDocument>> {
  const held = new Map<string, ContentDocument>();
  let checkpoint: Checkpoint = { token: null };
  for (;;) {
    const reply = await ask<PullResponse>(account, '/sync/pull', { checkpoint, batchSize: pullBatchSize });
    for (const doc of reply.documents) held.set(doc.id, doc);
    // A page can stop short with more to come.
    if (reply.documents.length === 0 || reply.checkpoint.token === checkpoint.token) return held;
    checkpoint = reply.checkpoint;
  }
}

/**
 * What the account lacks of the documents, or holds an earlier copy of: notes and pages with the decks and topics they
 * are in, and of the account's own also everything else, as 1.2.13 would have synced it.
 */
function unsaved(account: string, documents: ContentDocument[], held: Held): ContentDocument[] {
  const present = documents.filter((doc) => !doc._deleted);
  const later = documents.filter((doc) => laterThanHeld(held, doc));
  const unsaved = new Map<string, ContentDocument>();
  for (const doc of later) {
    const deletes = doc._deleted && held(doc.id)?._deleted === false;
    if (doc.userId === account && (deletes || (!doc._deleted && !isOffered(doc)))) unsaved.set(doc.id, doc);
  }
  for (const note of later) {
    if (isOffered(note) && !note._deleted) for (const doc of keeping(held, present, note)) unsaved.set(doc.id, doc);
  }
  return [...unsaved.values()];
}

/** Saves the documents to the account, and returns those it lacked. By then the server has confirmed each, or holds a later copy. */
async function save(account: string, documents: ContentDocument[]): Promise<ContentDocument[]> {
  const held = await pullAll(account);
  const saved = new Map<string, ContentDocument>();
  for (let round = 0; round < pushRounds; round++) {
    const sending = unsaved(account, documents, (id) => held.get(id));
    if (sending.length === 0) return [...saved.values()];
    for (let start = 0; start < sending.length; start += pushBatchSize) {
      const batch = sending.slice(start, start + pushBatchSize);
      const conflicts = await push(
        account,
        batch.map(({ serverEtag: _, ...doc }) => ({ newDocumentState: doc as ContentDocument, assumedMasterState: held.get(doc.id) })),
      );
      for (const doc of batch) {
        held.set(doc.id, doc);
        saved.set(doc.id, doc);
      }
      for (const doc of conflicts) {
        held.set(doc.id, doc);
        saved.delete(doc.id);
      }
    }
  }
  throw new Error('The account’s notes kept changing in another app');
}

/**
 * Saves what 1.2.13 left for `account` and for its guest to the account, and only then deletes it, with the old session.
 * Returns the account's own notes and pages that it saved. Stopped at any point, it can be run again.
 */
export const moveV1Notes = (account: string): Promise<Kind[]> =>
  // Each window's panel starts this.
  navigator.locks.request('v1-notes', async () => {
    const { session, documents } = await leftFor(account);
    const saved = documents.length > 0 ? await save(account, documents) : [];
    // What can't be deleted now is tried again the next time the panel opens.
    await eraseV1Content(account, documents, session).then(forgetOldSession, () => {});
    return notesIn(saved.filter(({ userId }) => userId === account));
  });
