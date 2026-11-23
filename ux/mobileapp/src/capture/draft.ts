import type { NoteFields } from '@/storage/content';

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

export const emptyFlashcard: Flashcard = { front: '', back: '', hint: '' };
export const emptyCloze: Cloze = { title: '', text: '' };

const blank = /\{\{([^}]+)\}\}/g;

export const clozeAnswers = (text: string) => [...text.matchAll(blank)].map((match) => match[1].trim());

export const clozePreview = (text: string) => text.replace(blank, '_____');

export const canAddFlashcard = (card: Flashcard) => card.front.trim() !== '' && card.back.trim() !== '';

export const canAddCloze = (card: Cloze) => clozeAnswers(card.text).length > 0;

export const canSave = (draft: NoteDraft) => draft.content.trim() !== '';

export function noteFields(draft: NoteDraft): NoteFields {
  return {
    title: draft.title,
    content: draft.content.trim(),
    tags: draft.tags,
    topicId: draft.deckId,
    ...(draft.flashcard && { flashcard: draft.flashcard }),
    ...(draft.cloze && { cloze: { ...draft.cloze, answers: clozeAnswers(draft.cloze.text) } }),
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
