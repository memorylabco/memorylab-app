import { clozeAnswers, fillBlanks, type ContentDocument } from '@memorylab/core';
import type { NoteFields } from '@memorylab/storage';

// The fields the web's note editor (RevisionNoteEditor) keeps for each card.
export type Flashcard = { front: string; back: string; hint: string };
export type Cloze = { title: string; text: string };

export type NoteDraft = {
  title: string;
  content: string;
  deckId: string | null;
  tags: string[];
  flashcard?: Flashcard;
  cloze?: Cloze;
};

export const emptyDraft: NoteDraft = { title: '', content: '', deckId: null, tags: [] };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// Reads cards as the web's editor does, so a flashcard with only a hint counts as none.
export function draftOf(note: ContentDocument): NoteDraft {
  const { flashcard, cloze } = note;
  return {
    title: text(note.title),
    content: text(note.content),
    deckId: typeof note.topicId === 'string' ? note.topicId : null,
    tags: Array.isArray(note.tags) ? note.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    ...((flashcard?.front || flashcard?.back) && {
      flashcard: { front: text(flashcard.front), back: text(flashcard.back), hint: text(flashcard.hint) },
    }),
    ...(cloze?.text && { cloze: { title: text(cloze.title), text: text(cloze.text) } }),
  };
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

export type CardKind = 'flashcard' | 'cloze';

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
