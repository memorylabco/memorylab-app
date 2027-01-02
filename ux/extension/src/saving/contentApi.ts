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
  sameWriting,
  storedCard,
  suitsDraft,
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

/** Asks the content API as `account`, and throws SignedOut where someone else is signed in by then. */
export async function ask<Reply>(account: string, path: string, body?: object, signal?: AbortSignal): Promise<Reply> {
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
export function draftOf(
  { id, createdAt, page, captureMethod }: Pick<Draft, 'id' | 'createdAt' | 'captureMethod'> & { page: PageSelection },
  reply: SelectionNote,
): Draft {
  const { title, explanation, content, deck } = reply;
  const card = cardInReply(reply as { flashcard?: unknown; cloze?: unknown });
  return { id, createdAt, page, captureMethod, title, explanation, content, deck, ...(card ? draftFields({}, card) : {}) };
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
    draftOf({ id: crypto.randomUUID(), createdAt: Date.now(), page, captureMethod: 'keyIdeas' }, { ...idea, explanation: line, deck }),
  );
  return { ideas: notes, tooLittleText };
}

export const listDecks = async (account: string) => (await ask<{ decks: Deck[] }>(account, '/decks')).decks;

/** Has the AI draft another card of the kind given. */
export const redraft = (account: string, { id, title, content }: Draft, kind: CardKind, signal: AbortSignal): Promise<Card | null> =>
  draftCard<AbortSignal>(sendAs(account), { noteId: id, title, content }, kind, signal);

function documentOf({ id, createdAt, title, content, deck, captureMethod, draftedCard, ...cards }: Draft): ContentDocument {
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
    captureMethod,
    createdAt,
    updatedAt: Date.now(),
    _deleted: false,
  };
}

export type PushRow = { newDocumentState: ContentDocument; assumedMasterState?: ContentDocument };

/** Resolves to the server's copy of each document that it holds another version of, and so didn't write. */
export const push = (account: string, rows: PushRow[]) => ask<ContentDocument[]>(account, '/sync/push', rows);

/** Saves new notes, first due the day after. One already saved, whose answer was lost, stays as it is. */
export async function saveNotes(account: string, drafts: Draft[]): Promise<void> {
  await push(account, drafts.map((draft) => ({ newDocumentState: documentOf(draft) })));
}

/** The tries at saving a note the person wrote, any of which can have been saved with only its answer lost. */
export type Tries = { id: string; sent: ContentDocument[] };

export const newTries = (): Tries => ({ id: crypto.randomUUID(), sent: [] });

const filed = ({ topicId }: ContentDocument) => topicId ?? null;

/**
 * Saves a note the person wrote, as it is on this try, and resolves to it with its id. One note comes of all the tries,
 * unless it was changed or deleted in another app between them: that stays, and what was written here since is a new note.
 */
export async function saveWritten(account: string, written: Omit<Draft, 'id'>, tries: Tries): Promise<Draft> {
  const draft = { ...written, id: tries.id };
  const note = documentOf(draft);
  const before = [...tries.sent];
  tries.sent.push(note);
  const [stored] = await push(account, [{ newDocumentState: note }]);
  if (!stored) return draft;
  // Any change made elsewhere moves it.
  const isOurs = before.some(({ updatedAt }) => updatedAt === stored.updatedAt);
  if (isOurs && (await push(account, [{ newDocumentState: note, assumedMasterState: stored }])).length === 0) return draft;
  if (!stored._deleted && before.every((sent) => sameWriting(sent, note) && filed(sent) === filed(note))) return draft;
  Object.assign(tries, newTries());
  return saveWritten(account, written, tries);
}

/** Gives a saved note the exercise the AI drafts for it, if it still suits it, and resolves to the fields that hold it, or undefined for none. */
export async function draftExercise(account: string, draft: Draft): Promise<Partial<Draft> | undefined> {
  const { id, title, content } = draft;
  if (noteWords(draft).length < CARD_WORDS.fewest || !content) return undefined;
  const card = await draftCard(sendAs(account), { noteId: id, title, content }, 'pick');
  if (!card) return undefined;
  const fields = draftFields({}, card);
  await changeNote(account, draft, fields, { isEdit: false });
  return fields;
}

const cardFields = ({ flashcard, cloze, draftedCard }: Record<string, any>): Partial<Draft> => ({ flashcard, cloze, draftedCard });

const cardsOf = (note: Record<string, unknown>) => JSON.stringify([flashcardOf(note), clozeOf(note)]);

/** A note's cards were changed in another app, and are `now` these, or the note was deleted there. */
export class ChangedElsewhere extends Error {
  constructor(readonly now?: Partial<Draft>) {
    super('The note was changed or deleted in another app');
  }
}

// The cards of each change whose answer hasn't come, by note: the server can hold them though the panel doesn't know.
const unanswered = new Map<string, string[]>();

/**
 * Changes a saved note's deck or cards, keeping what was changed in other apps since, and resolves to the cards it then
 * has. It throws ChangedElsewhere where a change to its cards would undo one made there. A change that isn't the person's
 * edit is a draft, which any edit made elsewhere wins over.
 */
export async function changeNote(
  account: string,
  draft: Draft,
  { deck, ...cards }: Partial<Draft>,
  { isEdit = true }: { isEdit?: boolean } = {},
): Promise<Partial<Draft>> {
  const { id } = draft;
  const changesCards = Object.keys(cards).length > 0;
  const isRewrite = isEdit && cards.draftedCard !== undefined;
  const filing = deck === undefined ? {} : { topicId: deck?.id ?? null };
  // A push that names no earlier copy writes nothing over a saved note, and is answered with it.
  let [stored] = await push(account, [{ newDocumentState: documentOf(draft) }]);
  for (let tries = 0; stored && tries < 3; tries++) {
    if (stored._deleted) throw new ChangedElsewhere();
    if (!isEdit && !suitsDraft(stored, draft)) break;
    const isAsShown = cardsOf(stored) === cardsOf(draft);
    const isOurs = unanswered.get(id)?.includes(cardsOf(stored));
    if (changesCards && !isAsShown && !isOurs) throw new ChangedElsewhere(cardFields(stored));
    const count = isRewrite ? { exerciseRewrites: (stored.exerciseRewrites ?? 0) + 1 } : {};
    const fields = { ...(changesCards && !isAsShown ? cardFields(draft) : {}), ...cards, ...count, ...filing };
    const updatedAt = isEdit ? Math.max(Date.now(), stored.updatedAt + 1) : stored.updatedAt + 1;
    const changed: ContentDocument = { ...stored, ...fields, lastEdit: lastEditAfter(stored, fields, updatedAt), updatedAt };
    const [conflict] = await push(account, [{ newDocumentState: changed, assumedMasterState: stored }]).catch((error: unknown) => {
      // A move carries the cards the server has, which can be another app's.
      if (changesCards) unanswered.set(id, [...(unanswered.get(id) ?? []), cardsOf(changed)]);
      throw error;
    });
    if (!conflict) {
      unanswered.delete(id);
      return cardFields(changed);
    }
    stored = conflict;
  }
  throw new Error('The note couldn’t be changed');
}
