import type { ContentDocument } from './contentDocument';

const editedFields = ['title', 'content', 'topicId', 'tags', 'flashcard', 'cloze'];

/** When a note was edited, true only while its `updatedAt` is still `asOf`: an app that doesn't keep this moves only `updatedAt`. */
type LastEdit = { at: number; asOf: number };

/** When the note's title, text, deck, tags or cards last changed, where its `updatedAt` also moves as it is rated. */
export function editedAtOf(note: ContentDocument): number {
  const lastEdit = note.lastEdit as LastEdit | undefined;
  return lastEdit && lastEdit.asOf === note.updatedAt ? lastEdit.at : note.updatedAt;
}

/** The `lastEdit` a note takes as `changes` are written to it at `updatedAt`, undefined when they are an edit. */
export function lastEditAfter(note: ContentDocument, changes: Partial<ContentDocument>, updatedAt: number): LastEdit | undefined {
  const same = (field: string) => JSON.stringify(changes[field] ?? null) === JSON.stringify(note[field] ?? null);
  const edits = editedFields.some((field) => field in changes && !same(field));
  return edits ? undefined : { at: editedAtOf(note), asOf: updatedAt };
}
