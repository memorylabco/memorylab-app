import {
  CARD_WORDS,
  cardInReply,
  clozeOf,
  draftCard,
  draftFields,
  flashcardOf,
  initializeReviewData,
  lastEditAfter,
  noteWords,
  storedCard,
  type Card,
  type CardKind,
  type ContentDocument,
} from '@memorylab/core';
import { authorisedFetch } from 'webapp-v2/src/auth/authorisedFetch';
import { idToken } from '../session/session';
import type { Deck, Draft, PageSelection } from './draft';

const answerWithinMs = 60_000;

// As that account only: someone else can sign in while a request is on its way.
const sendAs = (account: string) => (path: string, init: RequestInit) =>
  authorisedFetch(import.meta.env.VITE_CONTENT_API_URL, (forceRefresh) => idToken(forceRefresh, account))(path, { ...init, signal: AbortSignal.any([AbortSignal.timeout(answerWithinMs), ...(init.signal ? [init.signal] : [])]) });

/** The content API's answer to a request it won't do, with the reason it names, if any. */
export class Refused extends Error {
  constructor(
    path: string,
    status: number,
    readonly code: string | undefined,
  ) {
    super(`The content API answered ${status} to ${path}`);
  }
}

async function ask<Reply>(account: string, path: string, body?: object, signal?: AbortSignal): Promise<Reply> {
  const response = await sendAs(account)(
    path,
    body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal } : { method: 'GET', signal },
  );
  if (!response.ok) {
    const { code } = await response.json().catch(() => ({}));
    throw new Refused(path, response.status, code);
  }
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
export const noteFromSelection = (account: string, page: PageSelection) => ask<SelectionNote>(account, '/ai/selection-note', page);

type Idea = Pick<SelectionNote, 'title' | 'content' | 'flashcard' | 'cloze'> & { line: string };
type IdeasReply = { ideas: Idea[]; deck: Deck | null; tooLittleText: boolean };

/** Has the AI find a page's key ideas, each as a note it could be. It saves nothing. */
export async function findKeyIdeas(account: string, { text, pageTitle, url }: { text: string; pageTitle: string; url?: string }, signal: AbortSignal) {
  const { ideas, deck, tooLittleText } = await ask<IdeasReply>(account, '/ai/key-ideas', { text, pageTitle, url }, signal);
  const page = { selection: '', before: '', after: '', pageTitle, ...(url ? { url } : {}) };
  const notes = ideas.map(({ line, ...idea }) =>
    draftOf({ id: crypto.randomUUID(), createdAt: Date.now(), page }, { ...idea, explanation: line, deck }),
  );
  return { ideas: notes, tooLittleText };
}

export const listDecks = async (account: string) => (await ask<{ decks: Deck[] }>(account, '/decks')).decks;

/** Has the AI draft another card of the kind given. */
export const redraft = (account: string, { id, title, content }: Draft, kind: CardKind, signal: AbortSignal): Promise<Card | null> =>
  draftCard<AbortSignal>(sendAs(account), { noteId: id, title, content }, kind, signal);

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
const push = (account: string, rows: PushRow[]) => ask<ContentDocument[]>(account, '/sync/push', rows);

/** Saves new notes, first due the day after. One already saved, whose answer was lost, stays as it is. */
export async function saveNotes(account: string, drafts: Draft[]): Promise<void> {
  await push(account, drafts.map((draft) => ({ newDocumentState: documentOf(draft) })));
}

/** Saves a note the person wrote. Trying again saves it as they have changed it since, and still makes one note. */
export async function saveWritten(account: string, draft: Draft): Promise<void> {
  const note = documentOf(draft);
  const [stored] = await push(account, [{ newDocumentState: note }]);
  if (!stored) return;
  const conflicts = await push(account, [{ newDocumentState: note, assumedMasterState: stored }]);
  if (conflicts.length > 0) throw new Error('The note was changed in another app');
}

/** Gives a saved note the exercise the AI drafts for it, and resolves to the fields that hold it, or undefined for none. */
export async function draftExercise(account: string, draft: Draft): Promise<Partial<Draft> | undefined> {
  const { id, title, content } = draft;
  if (noteWords(draft).length < CARD_WORDS.fewest || !content) return undefined;
  const card = await draftCard(sendAs(account), { noteId: id, title, content }, 'pick');
  if (!card) return undefined;
  const fields = draftFields({}, card);
  await changeNote(account, draft, fields, { isEdit: false });
  return fields;
}

const cardsOf = (note: Record<string, unknown>) => JSON.stringify([flashcardOf(note), clozeOf(note)]);

/**
 * Changes a saved note's deck or cards, keeping what was changed in other apps since. It throws if its cards were. Any
 * edit made elsewhere wins over a change that isn't the person's edit.
 */
export async function changeNote(
  account: string,
  draft: Draft,
  { deck, ...cards }: Partial<Draft>,
  { isEdit = true }: { isEdit?: boolean } = {},
): Promise<void> {
  const fields = { ...cards, ...(deck === undefined ? {} : { topicId: deck?.id ?? null }) };
  // A push that names no earlier copy writes nothing over a saved note, and is answered with it.
  let [stored] = await push(account, [{ newDocumentState: documentOf(draft) }]);
  for (let tries = 0; stored && !stored._deleted && tries < 3; tries++) {
    if (Object.keys(cards).length > 0 && cardsOf(stored) !== cardsOf(draft)) break;
    const updatedAt = isEdit ? Math.max(Date.now(), stored.updatedAt + 1) : stored.updatedAt + 1;
    const changed = { ...stored, ...fields, lastEdit: lastEditAfter(stored, fields, updatedAt), updatedAt };
    const [conflict] = await push(account, [{ newDocumentState: changed, assumedMasterState: stored }]);
    if (!conflict) return;
    stored = conflict;
  }
  throw new Error('The note was changed or deleted in another app');
}
