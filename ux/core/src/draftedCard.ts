import { clozeAnswers } from './cloze';
import type { ContentDocument } from './contentDocument';
import { CARD_WORDS, changedSubstantially, noteWords, type NoteText } from './noteWords';

export type Flashcard = { front: string; back: string; hint: string };
export type Cloze = { title: string; text: string };
export type CardKind = 'flashcard' | 'cloze';

/** One card, of either kind. */
export type Card = { flashcard: Flashcard; cloze?: undefined } | { cloze: Cloze; flashcard?: undefined };

/** What of a note holds its cards. `draftedCard` is the card the AI last drafted for it, as drafted, which no edit to the card touches. */
type Cards = { flashcard?: any; cloze?: any; draftedCard?: any; [field: string]: any };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// As every app reads them, a flashcard with only a hint is none.
export function flashcardOf(note: Cards | undefined): Flashcard | undefined {
  const card = note?.flashcard;
  if (!card?.front && !card?.back) return undefined;
  return { front: text(card.front), back: text(card.back), hint: text(card.hint) };
}

export function clozeOf(note: Cards | undefined): Cloze | undefined {
  const card = note?.cloze;
  if (!card?.text) return undefined;
  return { title: text(card.title), text: text(card.text) };
}

/** The fields that store a card, keeping whatever else another app keeps on it. */
export function storedCard(note: Cards, kind: CardKind, card: Flashcard | Cloze) {
  if (kind === 'flashcard') return { flashcard: { ...note.flashcard, ...card } };
  const { title, text } = card as Cloze;
  return { cloze: { ...note.cloze, title, text, answers: clozeAnswers(text) } };
}

const same = (a: object | undefined, b: object | undefined) => !!a && JSON.stringify(a) === JSON.stringify(b);

/** The kind of the note's card that is still as the AI drafted it. A card edited since, in any app, is the person's own. */
export function untouchedDraft(note: Cards): CardKind | undefined {
  const drafted = note.draftedCard ?? undefined;
  if (same(flashcardOf(note), flashcardOf(drafted))) return 'flashcard';
  if (same(clozeOf(note), clozeOf(drafted))) return 'cloze';
  return undefined;
}

/** Whether the note can be given a draft: it has no card but an untouched one, and the person hasn't removed one from it. */
export function takesDraft(note: Cards): boolean {
  const kind = untouchedDraft(note);
  if (kind) return !(kind === 'flashcard' ? clozeOf(note) : flashcardOf(note));
  return !flashcardOf(note) && !clozeOf(note) && !note.draftedCard;
}

/** Whether a card drafted for the text `asked` still suits the note, which can have been rewritten, archived or given a card since. */
export function suitsDraft(note: Cards, asked: NoteText): boolean {
  if (note.isArchived === true || !takesDraft(note)) return false;
  const words = noteWords({ title: text(note.title), content: text(note.content) });
  return !changedSubstantially(noteWords(asked), words, CARD_WORDS.change);
}

/** The fields that put a drafted card, or none, on a note in place of its untouched draft. */
export function draftFields(note: Cards, card: Card | null): Partial<ContentDocument> {
  const kind = untouchedDraft(note);
  return {
    ...(kind ? { [kind]: undefined } : {}),
    ...(card?.flashcard ? storedCard({}, 'flashcard', card.flashcard) : {}),
    ...(card?.cloze ? storedCard({}, 'cloze', card.cloze) : {}),
    draftedCard: card ?? undefined,
  };
}

/** The fields that put another draft the person asked for in place of its untouched one, and count it in `exerciseRewrites`. */
export function rewriteFields(note: Cards, card: Card): Partial<ContentDocument> {
  return { ...draftFields(note, card), exerciseRewrites: (note.exerciseRewrites ?? 0) + 1 };
}

/** The note as the person left it, without the AI's draft while that is untouched. */
export function withoutDraft<T extends Cards>(note: T): T {
  const kind = untouchedDraft(note);
  return { ...note, draftedCard: undefined, ...(kind ? { [kind]: undefined } : {}) };
}
