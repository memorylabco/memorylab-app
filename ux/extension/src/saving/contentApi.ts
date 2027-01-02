import {
  cardInReply,
  clozeOf,
  draftCard,
  draftFields,
  flashcardOf,
  initializeReviewData,
  lastEditAfter,
  storedCard,
  type Card,
  type CardKind,
  type ContentDocument,
} from '@memorylab/core';
import { authorisedFetch } from 'webapp-v2/src/auth/authorisedFetch';
import { idToken } from '../session/session';
import type { Deck, Draft, PageSelection } from './draft';

const answerWithinMs = 60_000;

const send = (path: string, init: RequestInit) =>
  authorisedFetch(
    import.meta.env.VITE_CONTENT_API_URL,
    idToken,
  )(path, { ...init, signal: AbortSignal.any([AbortSignal.timeout(answerWithinMs), ...(init.signal ? [init.signal] : [])]) });

async function ask<Reply>(path: string, body?: object): Promise<Reply> {
  const response = await send(
    path,
    body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { method: 'GET' },
  );
  if (!response.ok) throw new Error(`The content API answered ${response.status} to ${path}`);
  return response.json();
}

/** The content API's reply to a selection, for someone signed in or not. */
export type SelectionNote = {
  title: string;
  explanation: string;
  content: string;
  flashcard: unknown;
  cloze: unknown;
  deck: Deck | null;
};

/** The note a reply holds, under the id and the time the person saved the selection with. */
export function draftOf({ id, createdAt, page }: { id: string; createdAt: number; page: PageSelection }, reply: SelectionNote): Draft {
  const { title, explanation, content, deck } = reply;
  const card = cardInReply(reply as { flashcard?: unknown; cloze?: unknown });
  return { id, createdAt, page, title, explanation, content, deck, ...(card ? draftFields({}, card) : {}) };
}

/** Has the AI write a note from a selection. It saves nothing. */
export const noteFromSelection = (page: PageSelection) => ask<SelectionNote>('/ai/selection-note', page);

export const listDecks = async () => (await ask<{ decks: Deck[] }>('/decks')).decks;

/** Has the AI draft another card of the kind given. */
export const redraft = ({ id, title, content }: Draft, kind: CardKind, signal: AbortSignal): Promise<Card | null> =>
  draftCard<AbortSignal>(send, { noteId: id, title, content }, kind, signal);

function documentOf({ id, createdAt, title, content, deck, draftedCard, ...cards }: Draft): ContentDocument {
  const [flashcard, cloze] = [flashcardOf(cards), clozeOf(cards)];
  return {
    id,
    // The server takes the account from the token.
    userId: '',
    contentType: 'note',
    title,
    content,
    tags: [],
    topicId: deck?.id ?? null,
    reviewData: initializeReviewData(),
    ...(flashcard && storedCard({}, 'flashcard', flashcard)),
    ...(cloze && storedCard({}, 'cloze', cloze)),
    draftedCard,
    createdAt,
    updatedAt: Date.now(),
    _deleted: false,
  };
}

type PushRow = { newDocumentState: ContentDocument; assumedMasterState?: ContentDocument };

/** Resolves to the server's copy of each document that it holds another version of, and so didn't write. */
const push = (rows: PushRow[]) => ask<ContentDocument[]>('/sync/push', rows);

/** Saves new notes, first due the day after. One already saved, whose answer was lost, stays as it is. */
export async function saveNotes(drafts: Draft[]): Promise<void> {
  await push(drafts.map((draft) => ({ newDocumentState: documentOf(draft) })));
}

const cardsOf = (note: Record<string, unknown>) => JSON.stringify([flashcardOf(note), clozeOf(note)]);

/** Changes a saved note's deck or cards, keeping what was changed in other apps since. It throws if its cards were. */
export async function changeNote(draft: Draft, { deck, ...cards }: Partial<Draft>): Promise<void> {
  const fields = { ...cards, ...(deck === undefined ? {} : { topicId: deck?.id ?? null }) };
  // A push that names no earlier copy writes nothing over a saved note, and is answered with it.
  let [stored] = await push([{ newDocumentState: documentOf(draft) }]);
  for (let tries = 0; stored && !stored._deleted && tries < 3; tries++) {
    if (Object.keys(cards).length > 0 && cardsOf(stored) !== cardsOf(draft)) break;
    const updatedAt = Math.max(Date.now(), stored.updatedAt + 1);
    const changed = { ...stored, ...fields, lastEdit: lastEditAfter(stored, fields, updatedAt), updatedAt };
    const [conflict] = await push([{ newDocumentState: changed, assumedMasterState: stored }]);
    if (!conflict) return;
    stored = conflict;
  }
  throw new Error('The note was changed or deleted in another app');
}
