import type { ContentDocument } from './contentDocument';

/** The kept note as merging the other note into it leaves it. */
export function mergedNote(kept: ContentDocument, _merged: ContentDocument): ContentDocument {
  return kept;
}
