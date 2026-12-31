import type { ContentDocument } from './contentDocument';
import { sameWriting } from './merges';

/** When a note was edited, true only while its `updatedAt` is still `asOf`: an app that doesn't keep this moves only `updatedAt`. */
type LastEdit = { at: number; asOf: number };

/** When the note's title, text, deck, tags or cards last changed, where its `updatedAt` also moves as it is rated. */
export function editedAtOf(note: ContentDocument): number {
  const lastEdit = note.lastEdit as LastEdit | undefined;
  return lastEdit && lastEdit.asOf === note.updatedAt ? lastEdit.at : note.updatedAt;
}

const filing = (note: ContentDocument) => JSON.stringify([note.topicId ?? null, note.tags ?? []]);

/** The `lastEdit` a note takes as `changes` are written to it at `updatedAt`, undefined when they are an edit. */
export function lastEditAfter(note: ContentDocument, changes: Partial<ContentDocument>, updatedAt: number): LastEdit | undefined {
  const changed = { ...note, ...changes };
  const edits = !sameWriting(note, changed) || filing(note) !== filing(changed);
  return edits ? undefined : { at: editedAtOf(note), asOf: updatedAt };
}
