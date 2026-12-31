import type { ContentDocument } from './contentDocument';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const tagsOf = (note: ContentDocument): string[] => (Array.isArray(note.tags) ? note.tags : []);

/** The ids of the notes merged into the note, each once, oldest merge first. */
export const mergedNoteIds = (note: ContentDocument): string[] =>
  Array.isArray(note.mergedNoteIds) ? note.mergedNoteIds.filter((id): id is string => typeof id === 'string') : [];

const unlinked = (content: string, id: string) =>
  content.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (link, target: string, shown: string) => (target === id ? shown : link));

/**
 * The kept note as merging the other note into it leaves it: the other note's text after a blank line, both notes'
 * tags, and the rest its own.
 */
export function mergedNote(kept: ContentDocument, merged: ContentDocument): ContentDocument {
  const content = [unlinked(text(kept.content), merged.id), unlinked(text(merged.content), kept.id)]
    .filter((part) => part.trim())
    .join('\n\n');
  return {
    ...kept,
    content,
    tags: [...new Set([...tagsOf(kept), ...tagsOf(merged)])],
    mergedNoteIds: [...new Set([...mergedNoteIds(kept), merged.id])],
  };
}
