import type { Storage } from '../storage/storage';
import { announceV1Chosen, deleteV1Content, v1Content, within } from './v1Database';

/** What v1 left that only this browser may hold: `sure` notes the account lacks, and whether there may be more. */
export type V1Left = { sure: number; more: boolean };

const unread: V1Left = { sure: 0, more: true };

/**
 * The notes v1 left for a person whose first sync hasn't finished, or null if none may be lost. Until it has, the
 * account's own notes that haven't arrived may be on the server or not. A guest's never are, as v1 sent none of them.
 */
export async function v1LeftBeforeOffer(storage: Storage, userId: string): Promise<V1Left | null> {
  try {
    if (await storage.read('v1LeftoversChosen')) return null;
    const found = await within(v1Content(userId).then((leftovers) => ({ leftovers })));
    if (!found) return unread;
    const { leftovers } = found;
    if (!leftovers?.length) return null;
    const lacking = await storage.read('v1Offer', userId, leftovers);
    if (lacking.length === 0) return null;
    const guests = new Set(leftovers.flatMap((doc) => (doc.userId === userId ? [] : [doc.id])));
    const sure = lacking.filter((note) => guests.has(note.id)).length;
    return { sure, more: sure < lacking.length };
  } catch {
    return unread;
  }
}

/** Deletes what v1 left in this browser, as the person chose, and offers none of it again. */
export async function discardV1Left(storage: Storage, userId: string) {
  await storage.write('chooseV1Leftovers', userId, [], []);
  announceV1Chosen();
  await deleteV1Content();
}
