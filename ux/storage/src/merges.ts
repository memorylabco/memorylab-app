import type { ContentDocument, SavedConnection } from '@memorylab/core';

import { getDocument } from './content';
import type { Database } from './database';

export type MergeOffer = {
  connection: SavedConnection;
  /** The older note, which a merge keeps. */
  kept: ContentDocument;
  /** The newer note, which a merge deletes. */
  merged: ContentDocument;
  /** The kept note as the merge would leave it. */
  result: ContentDocument;
};

export function mergeOffer(_db: Database, _userId: string, _noteId: string): MergeOffer | undefined {
  return undefined;
}

export function mergeNotes(db: Database, userId: string, connectionId: string): ContentDocument {
  const offer = getDocument(db, userId, connectionId) as SavedConnection;
  return getDocument(db, userId, offer.toNoteId)!;
}

export function keepBothNotes(db: Database, userId: string, connectionId: string): SavedConnection {
  return getDocument(db, userId, connectionId) as SavedConnection;
}
