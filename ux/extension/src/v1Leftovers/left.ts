import type { ContentDocument } from '@memorylab/core';
import { v1Content, within, type V1Session } from 'webapp-v2/src/v1Leftovers/v1Database';
import { isOffered } from 'webapp-v2/src/v1Leftovers/words';

/** What 1.2.13 left in Chrome for the person signed in, or for nobody yet. */
export type Left = { session: V1Session; documents: ContentDocument[] };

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

/** Forgets who was signed in to 1.2.13. */
export const forgetOldSession = () => chrome.storage.local.remove(['token', 'refreshToken', 'user', 'isAnonymous', 'anonymousUserId']);

/** What 1.2.13 left for the guest who used it and for `account`, with what the account deleted. It throws if that can't be read. */
export async function leftFor(account?: string): Promise<Left> {
  const session = await oldSession();
  const read = await within(v1Content(account, { session, deletions: true }).then((documents = []) => ({ documents })));
  if (!read) throw new Error('What 1.2.13 left took too long to read');
  return { session, documents: read.documents };
}

/** The notes and pages among the documents. */
export const notesIn = (documents: ContentDocument[]): Kind[] =>
  documents.flatMap((doc) => (isOffered(doc) && !doc._deleted ? [{ kind: doc.contentType === 'page' ? 'page' : 'note' }] : []));
