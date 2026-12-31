import type { ContentDocument } from './contentDocument';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const hasText = (part: string) => part.trim() !== '';

/** The ids of the notes merged into the note, each once, oldest merge first. */
export const mergedNoteIds = (note: ContentDocument): string[] =>
  Array.isArray(note.mergedNoteIds) ? note.mergedNoteIds.filter((id): id is string => typeof id === 'string') : [];

function mergedTags(kept: ContentDocument, merged: ContentDocument): string[] {
  const tags = new Map<string, string>();
  for (const note of [kept, merged]) {
    for (const tag of Array.isArray(note.tags) ? note.tags : []) {
      if (typeof tag === 'string' && !tags.has(tag.toLocaleLowerCase())) tags.set(tag.toLocaleLowerCase(), tag);
    }
  }
  return [...tags.values()];
}

const unlinked = (content: string, id: string) =>
  content.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (link, target: string, shown: string) => (target === id ? shown : link));

const titleKey = (title: unknown) => text(title).toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// As every app reads them, a flashcard with only a hint is none.
const hasFlashcard = (note: ContentDocument) => hasText(text(note.flashcard?.front)) || hasText(text(note.flashcard?.back));

const hasCloze = (note: ContentDocument) => hasText(text(note.cloze?.text));

function flashcardText(note: ContentDocument): string[] {
  const { front, back, hint } = note.flashcard;
  return [`Front: ${text(front)}`, `Back: ${text(back)}`, ...(hasText(text(hint)) ? [`Hint: ${text(hint)}`] : [])];
}

function clozeText(note: ContentDocument): string[] {
  return [text(note.cloze.title), text(note.cloze.text).replace(/\{\{([^}]+)\}\}/g, '**$1**')];
}

/**
 * The kept note as merging the other note into it leaves it. The other note's title, unless it is the kept note's,
 * and its text follow the kept note's text. The kept note takes each kind of card it lacks, and the other note's card
 * of a kind it has follows as text. Tags are both notes', and the rest is the kept note's.
 */
export function mergedNote(kept: ContentDocument, merged: ContentDocument): ContentDocument {
  const takesFlashcard = hasFlashcard(merged) && !hasFlashcard(kept);
  const takesCloze = hasCloze(merged) && !hasCloze(kept);
  const added = [
    titleKey(merged.title) && titleKey(merged.title) !== titleKey(kept.title) ? text(merged.title).trim() : '',
    unlinked(text(merged.content), kept.id),
    ...(hasFlashcard(merged) && !takesFlashcard ? flashcardText(merged) : []),
    ...(hasCloze(merged) && !takesCloze ? clozeText(merged) : []),
  ];
  return {
    ...kept,
    content: [unlinked(text(kept.content), merged.id), ...added].filter(hasText).join('\n\n'),
    tags: mergedTags(kept, merged),
    ...(takesFlashcard ? { flashcard: merged.flashcard } : {}),
    ...(takesCloze ? { cloze: merged.cloze } : {}),
    mergedNoteIds: [...new Set([...mergedNoteIds(kept), merged.id])],
  };
}
