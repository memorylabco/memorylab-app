import type { ContentDocument } from '@memorylab/core';
import { v1Content, within, type V1Session } from 'webapp-v2/src/v1Leftovers/v1Database';
import { isOffered } from 'webapp-v2/src/v1Leftovers/words';
import type { Account } from '../session/session';

/**
 * What 1.2.13 left in Chrome for the person signed in, or for nobody yet. `begunWith` is the account that some of the
 * guest's notes may already be in, and that the rest go to.
 */
export type Left = { session: V1Session; documents: ContentDocument[]; begunWith?: Account };

export type Kind = { kind: 'note' | 'page' };

async function oldSession(): Promise<V1Session> {
  const { isAnonymous, ...session } = await chrome.storage.local.get<V1Session & { user?: { email?: string } }>([
    'user',
    'isAnonymous',
    'anonymousUserId',
  ]);
  // Before 1.2.13 kept whether someone was a guest, it told by their having no email address.
  return { ...session, isAnonymous: isAnonymous ?? (session.user !== undefined && !session.user.email) };
}

/** Keeps the guest's notes for `account` alone from now on, as the first of them are about to be sent to it. */
export const beginWith = (account: Account) => chrome.storage.local.set({ v1NotesBegunWith: account });

/** Forgets who was signed in to 1.2.13, and where the guest's notes went. */
export const forgetOldSession = () =>
  chrome.storage.local.remove(['token', 'refreshToken', 'user', 'isAnonymous', 'anonymousUserId', 'v1NotesBegunWith']);

/** Whether the guest's notes began to go to an account other than `account`. */
export const isAnothers = (begunWith: Account | undefined, account: string | undefined) =>
  begunWith !== undefined && account !== undefined && begunWith.id !== account;

/**
 * What 1.2.13 left for `account`, with what it deleted, and for the guest who used it, unless their notes began to go to
 * another account. It throws if that can't be read.
 */
export async function leftFor(account?: string): Promise<Left> {
  const { v1NotesBegunWith: begunWith } = await chrome.storage.local.get<{ v1NotesBegunWith?: Account }>(['v1NotesBegunWith']);
  const session = isAnothers(begunWith, account) ? {} : await oldSession();
  const read = await within(v1Content(account, { session, deletions: true }).then((documents = []) => ({ documents })));
  if (!read) throw new Error('What 1.2.13 left took too long to read');
  return { session, documents: read.documents, begunWith };
}

/** The notes and pages among the documents. */
export const notesIn = (documents: ContentDocument[]): Kind[] =>
  documents.flatMap((doc) => (isOffered(doc) && !doc._deleted ? [{ kind: doc.contentType === 'page' ? 'page' : 'note' }] : []));
