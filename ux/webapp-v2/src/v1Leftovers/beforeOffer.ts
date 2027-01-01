import type { ContentDocument } from '@memorylab/core';

import type { Storage } from '../storage/storage';
import { announceV1Chosen, eraseV1Content, v1Content, within } from './v1Database';

/**
 * What v1 left, how many of its notes the account is sure to lack, and whether it may lack more; or that it can't be
 * read.
 */
export type V1Left = { leftovers: ContentDocument[]; sure: number; more: boolean } | 'unread';

/**
 * The notes v1 left for a person whose first sync hasn't finished, or null if it left none. Until it has, the
 * account's own notes that haven't arrived may be on the server or not. A guest's never are, as v1 sent none of them.
 */
export async function v1LeftBeforeOffer(storage: Storage, userId: string): Promise<V1Left | null> {
  try {
    const found = await within(v1Content(userId).then((leftovers) => ({ leftovers })));
    if (!found) return 'unread';
    const { leftovers } = found;
    if (!leftovers?.some((doc) => doc.contentType === 'note')) return null;
    const lacking = await storage.read('v1Offer', userId, leftovers);
    const guests = new Set(leftovers.flatMap((doc) => (doc.userId === userId ? [] : [doc.id])));
    const sure = lacking.filter((note) => guests.has(note.id)).length;
    return { leftovers, sure, more: sure < lacking.length };
  } catch {
    return 'unread';
  }
}

/** Deletes the notes v1 left for the person, and throws if it can't. Ones that can't be read stay for a later sign-in. */
export async function discardV1Left(storage: Storage, userId: string, left: V1Left) {
  if (left === 'unread') return;
  await eraseV1Content(userId, left.leftovers);
  await storage.write('chooseV1Leftovers', userId, left.leftovers, []);
  announceV1Chosen(userId);
}
