import type { ContentDocument } from '@memorylab/core';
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

const blank = /\{\{([^}]+)\}\}/g;

export const clozeAnswers = (text: string) => [...text.matchAll(blank)].map((match) => match[1].trim());

export const clozePreview = (text: string) => text.replace(blank, '_____');

export const storedCloze = (cloze: Cloze) => ({ ...cloze, answers: clozeAnswers(cloze.text) });

export const canAddFlashcard = (card: Flashcard) => card.front.trim() !== '' && card.back.trim() !== '';

export const canAddCloze = (card: Cloze) => clozeAnswers(card.text).length > 0;

export const canSave = (draft: NoteDraft) => draft.content.trim() !== '';

export const hasWriting = (draft: NoteDraft) =>
  draft.title.trim() !== '' || draft.content.trim() !== '' || !!draft.flashcard || !!draft.cloze;

export const cardHasWriting = (flashcard: Flashcard, cloze: Cloze) =>
  [flashcard.front, flashcard.back, flashcard.hint, cloze.title, cloze.text].some((field) => field.trim() !== '');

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
