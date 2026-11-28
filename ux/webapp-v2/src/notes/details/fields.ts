import type { ContentDocument } from '@memorylab/core';

export type Flashcard = { front: string; back: string; hint: string };
export type Cloze = { title: string; text: string };
export type CardKind = 'flashcard' | 'cloze';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// As the other apps read them, a flashcard with only a hint is none.
export function flashcardOf(note: ContentDocument | undefined): Flashcard | undefined {
  const card = note?.flashcard;
  if (!card?.front && !card?.back) return undefined;
  return { front: text(card.front), back: text(card.back), hint: text(card.hint) };
}

export function clozeOf(note: ContentDocument | undefined): Cloze | undefined {
  const card = note?.cloze;
  if (!card?.text) return undefined;
  return { title: text(card.title), text: text(card.text) };
}

const blank = /\{\{([^}]+)\}\}/g;

export const clozeAnswers = (cloze: string) => [...cloze.matchAll(blank)].map((match) => match[1]!.trim());

export const canSaveFlashcard = (card: Flashcard) => card.front.trim() !== '' && card.back.trim() !== '';

export const canSaveCloze = (card: Cloze) => clozeAnswers(card.text).length > 0;

/** The fields that store a card, keeping whatever else another app keeps on it. */
export function storedCard(note: ContentDocument, kind: CardKind, card: Flashcard | Cloze) {
  if (kind === 'flashcard') return { flashcard: { ...note.flashcard, ...card } };
  const cloze = card as Cloze;
  return { cloze: { ...note.cloze, title: cloze.title, text: cloze.text, answers: clozeAnswers(cloze.text) } };
}

export function makeBlank(cloze: string, start: number, end: number): string {
  if (start >= end || !cloze.slice(start, end).trim()) return cloze;
  return `${cloze.slice(0, start)}{{${cloze.slice(start, end)}}}${cloze.slice(end)}`;
}

export const folded = (tag: string) => tag.toLocaleLowerCase();

export const sameTag = (a: string, b: string) => folded(a) === folded(b);

export function tagsOf(note: ContentDocument | undefined): string[] {
  return Array.isArray(note?.tags) ? note.tags.filter((tag): tag is string => typeof tag === 'string') : [];
}

/** The tags with the typed one added, trimmed, unless the note has it in any case. */
export function withTag(tags: string[], typed: string): string[] {
  const tag = typed.trim();
  return tag && !tags.some((kept) => sameTag(kept, tag)) ? [...tags, tag] : tags;
}

/** Each tag once, in the first spelling given. */
export function distinctTags(tags: string[]): string[] {
  return tags.reduce<string[]>((kept, tag) => withTag(kept, tag), []);
}
