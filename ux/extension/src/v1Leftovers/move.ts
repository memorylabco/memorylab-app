import type { Checkpoint, ContentDocument, PullResponse } from '@memorylab/core';
import { keeping, laterThanHeld, place, type Held } from 'webapp-v2/src/v1Leftovers/keeping';
import { eraseV1Content } from 'webapp-v2/src/v1Leftovers/v1Database';
import { isOffered } from 'webapp-v2/src/v1Leftovers/words';
import { ask, push } from '../saving/contentApi';
import { idToken, type Account } from '../session/session';
import { beginWith, forgetOldSession, isAnothers, leftFor, notesIn, type LeftNote } from './left';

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
 * are in, and of the account's own also everything else and each deletion, as 1.2.13 would have synced it.
 */
function unsaved(account: string, documents: ContentDocument[], held: Held): ContentDocument[] {
  const present = documents.filter((doc) => !doc._deleted);
  const later = documents.filter((doc) => laterThanHeld(held, doc));
  const unsaved = new Map<string, ContentDocument>();
  for (const doc of later) {
    if (doc.userId === account && (doc._deleted || !isOffered(doc))) unsaved.set(doc.id, doc);
  }
  // The account can have a note as late as 1.2.13's, and yet lack what that note is in.
  for (const doc of present) {
    const current = held(doc.id);
    if (!current || current._deleted || laterThanHeld(held, doc)) continue;
    if (isOffered(current)) for (const around of keeping(held, present, current).slice(0, -1)) unsaved.set(around.id, around);
    const topic = current.contentType === 'deck' && place(held, present, current.topicId, 'topic');
    if (topic && topic.write) unsaved.set(topic.doc.id, topic.doc);
  }
  for (const note of later) {
    if (isOffered(note) && !note._deleted) for (const doc of keeping(held, present, note)) unsaved.set(doc.id, doc);
  }
  return [...unsaved.values()];
}

/** Saves the documents to the account, and returns those it lacked. By then the server has confirmed each, or holds a later copy. */
async function save(account: Account, documents: ContentDocument[]): Promise<ContentDocument[]> {
  const held = await pullAll(account.id);
  const saved = new Map<string, ContentDocument>();
  for (let round = 0; round < pushRounds; round++) {
    const sending = unsaved(account.id, documents, (id) => held.get(id));
    if (sending.length === 0) return [...saved.values()];
    if (sending.some(({ userId }) => userId !== account.id)) {
      // Someone who has signed out since has nothing sent, and the notes stay free for another account.
      await idToken(false, account.id);
      await beginWith(account);
    }
    for (let start = 0; start < sending.length; start += pushBatchSize) {
      const batch = sending.slice(start, start + pushBatchSize);
      const conflicts = await push(
        account.id,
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
 * Saves what 1.2.13 left for `account` to it, and only then deletes that. Its guest's goes the same way with `addGuests`,
 * or where the person had added it and that stopped half-way. The old session goes once none of the guest's notes are left.
 * Returns the notes and pages that it moved, and the guest's that wait for the person's answer. Stopped at any point, it
 * can be run again.
 */
export const moveV1Notes = (account: Account, addGuests: boolean): Promise<{ moved: LeftNote[]; waiting: LeftNote[] }> =>
  // Each window's panel starts this.
  navigator.locks.request('v1-notes', async () => {
    const { session, own, guests, begunWith } = await leftFor(account.id);
    const adds = addGuests || begunWith?.id === account.id;
    const waiting = adds ? [] : notesIn(guests);
    const keepsGuests = waiting.length > 0;
    const documents = adds ? [...own, ...guests] : own;
    const saved = documents.length > 0 ? await save(account, documents) : [];
    if (!keepsGuests || own.length > 0) {
      // Without the session, the guest's are someone else's, and stay. What can't be deleted now is tried again the next time the panel opens.
      await eraseV1Content(account.id, keepsGuests ? own : [...own, ...guests], keepsGuests ? {} : session).then(
        // It names the guest whose notes wait here, or that another account still has to finish with.
        () => (keepsGuests || isAnothers(begunWith, account.id) ? undefined : forgetOldSession()),
        () => {},
      );
    }
    const ownSaved = notesIn(saved.filter(({ userId }) => userId === account.id));
    return { moved: [...(adds ? notesIn(guests) : []), ...ownSaved], waiting };
  });
