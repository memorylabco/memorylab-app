import { clozeAnswers, clozeOf, fillBlanks, flashcardOf, untouchedDraft, type Card, type CardKind, type Cloze, type ContentDocument, type Flashcard } from '@memorylab/core';
import type { NoteFields } from '@memorylab/storage';

export type { CardKind, Cloze, Flashcard };

export type NoteDraft = {
  title: string;
  content: string;
  deckId: string | null;
  tags: string[];
  flashcard?: Flashcard;
  cloze?: Cloze;
  /** The card the AI last drafted for the note, as it drafted it. It is never changed here. */
  drafted?: unknown;
};

export const emptyDraft: NoteDraft = { title: '', content: '', deckId: null, tags: [] };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export function draftOf(note: ContentDocument): NoteDraft {
  const [flashcard, cloze] = [flashcardOf(note), clozeOf(note)];
  return {
    title: text(note.title),
    content: text(note.content),
    deckId: typeof note.topicId === 'string' ? note.topicId : null,
    tags: Array.isArray(note.tags) ? note.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    ...(flashcard && { flashcard }),
    ...(cloze && { cloze }),
    ...(note.draftedCard && { drafted: note.draftedCard }),
  };
}

const cardsWithDraft = ({ flashcard, cloze, drafted }: NoteDraft) => ({ flashcard, cloze, draftedCard: drafted });

/** The note's card that is still as the AI drafted it. */
export function draftedIn(draft: NoteDraft): Card | undefined {
  const kind = untouchedDraft(cardsWithDraft(draft));
  if (kind === 'flashcard') return { flashcard: draft.flashcard! };
  return kind && { cloze: draft.cloze! };
}

/**
 * The cards a form takes from its note as that is stored now, as the AI can draft one, or another be asked for, while
 * it is open. A card the person changed in the form stays, and a first draft waits while they have one of their own.
 */
export function cardsNow(draft: NoteDraft, saved: NoteDraft, now: NoteDraft, writing: boolean): Pick<NoteDraft, CardKind | 'drafted'> | undefined {
  if (writing || (!draftedIn(now) && !draftedIn(saved))) return undefined;
  const changed = changedFields(draft, saved);
  if (changed.some((field) => field === 'flashcard' || field === 'cloze') && !saved.flashcard && !saved.cloze) return undefined;
  const taken = {
    flashcard: changed.includes('flashcard') ? draft.flashcard : now.flashcard,
    cloze: changed.includes('cloze') ? draft.cloze : now.cloze,
    drafted: now.drafted,
  };
  return differs(cardsWithDraft({ ...draft, ...taken }), cardsWithDraft(draft)) ? taken : undefined;
}

export const emptyFlashcard: Flashcard = { front: '', back: '', hint: '' };
export const emptyCloze: Cloze = { title: '', text: '' };

export const clozePreview = (text: string) => fillBlanks(text, () => '_____');

/** A cloze as written, but for a blank that holds braces, as a formula's can, which shows as what it holds. */
export const clozeAsShown = (text: string) => fillBlanks(text, (answer) => (/[{}]/.test(answer) ? answer : `{{${answer}}}`));

export const storedCloze = (cloze: Cloze) => ({ ...cloze, answers: clozeAnswers(cloze.text) });

export const canAddFlashcard = (card: Flashcard) => card.front.trim() !== '' && card.back.trim() !== '';

export const canAddCloze = (card: Cloze) => clozeAnswers(card.text).length > 0;

export const canSave = (draft: NoteDraft) => draft.content.trim() !== '';

export const hasWriting = (draft: NoteDraft) =>
  draft.title.trim() !== '' || draft.content.trim() !== '' || !!draft.flashcard || !!draft.cloze;

/** A card's editor, open on one kind with what is written for each. */
export type CardWriting = { kind: CardKind; flashcard: Flashcard; cloze: Cloze };

const differs = (one: unknown, other: unknown) => JSON.stringify(one) !== JSON.stringify(other);

type Cards = Pick<NoteDraft, 'flashcard' | 'cloze'>;

const cardsOf = ({ flashcard, cloze }: Cards) => ({ flashcard: flashcard ?? emptyFlashcard, cloze: cloze ?? emptyCloze });

/** A card's editor as it opens on one kind, with the cards given. */
export const cardWritingFor = (kind: CardKind, cards: Cards): CardWriting => ({ kind, ...cardsOf(cards) });

/** The kinds a card's editor holds writing for that its note's cards don't. */
export const kindsChanged = (writing: CardWriting, on: Cards) =>
  (['flashcard', 'cloze'] as const).filter((kind) => differs(writing[kind], cardsOf(on)[kind]));

export const cardChanged = (writing: CardWriting, on: Cards) => kindsChanged(writing, on).length > 0;

/**
 * Puts what a card's editor changed in its note's cards onto those cards as they are now, and says which of those it
 * changed have been changed since.
 */
export function ontoCards(writing: CardWriting, from: Cards, now: Cards): { card: CardWriting; clashes: CardKind[] } {
  const changed = kindsChanged(writing, from);
  const cards = cardsOf(now);
  return {
    card: { ...writing, ...cards, ...Object.fromEntries(changed.map((kind) => [kind, writing[kind]])) },
    clashes: changed.filter((kind) => differs(cardsOf(from)[kind], cards[kind]) && differs(writing[kind], cards[kind])),
  };
}

export const draftChanged = (draft: NoteDraft, from: NoteDraft) => differs(noteFields(draft), noteFields(from));

export type NoteField = keyof NoteDraft;

export const changedFields = (draft: NoteDraft, from: NoteDraft): NoteField[] =>
  (['title', 'content', 'deckId', 'tags', 'flashcard', 'cloze'] as const).filter((field) =>
    draftChanged({ ...from, [field]: draft[field] }, from),
  );

/**
 * Puts the changes a draft made to a note onto the note as it is now, and says which are to fields also changed in
 * the note since.
 */
export function ontoNote(draft: NoteDraft, from: NoteDraft, now: NoteDraft): { draft: NoteDraft; clashes: NoteField[] } {
  const changed = changedFields(draft, from);
  const changes = Object.fromEntries(changed.map((field) => [field, draft[field]]));
  const since = changedFields(now, from).filter((field) => draftChanged({ ...now, [field]: draft[field] }, now));
  return { draft: { ...now, ...changes }, clashes: changed.filter((field) => since.includes(field)) };
}

export function noteFields(draft: NoteDraft): NoteFields {
  return {
    title: draft.title,
    content: draft.content.trim(),
    tags: draft.tags,
    topicId: draft.deckId,
    ...(draft.flashcard && { flashcard: draft.flashcard }),
    ...(draft.cloze && { cloze: storedCloze(draft.cloze) }),
  };
}

// As the web's tag input: trimmed, kept as typed, and once.
export function withTag(tags: string[], typed: string): string[] {
  const tag = typed.trim();
  return tag && !tags.includes(tag) ? [...tags, tag] : tags;
}

export function makeBlank(text: string, selection: { start: number; end: number }): string {
  const { start, end } = selection;
  if (start >= end || !text.slice(start, end).trim()) return text;
  return `${text.slice(0, start)}{{${text.slice(start, end)}}}${text.slice(end)}`;
}

export function appendWords(text: string, words: string): string {
  if (!text || /\s$/.test(text)) return text + words;
  return `${text} ${words}`;
}
