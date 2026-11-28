import {
  allNotes,
  archiveNote,
  archivedDecks,
  changeSettings,
  createDocument,
  createNote,
  decks,
  decksByTopic,
  deleteDeck,
  deleteDocument,
  documentsToPush,
  dueNotes,
  editNote,
  getDocument,
  noteCounts,
  notesByDeck,
  recordReviewDay,
  removeUserData,
  reviewDates,
  searchCards,
  searchDecks,
  searchNotes,
  settings,
  storePull,
  storePush,
  syncCheckpoint,
  tags,
  topics,
  updateDocument,
  type Database,
} from '@memorylab/storage';

import { syncStatus } from '../sync/syncStatus';

/** The storage functions a screen can read by name. */
export const reads = {
  allNotes,
  archivedDecks,
  decks,
  decksByTopic,
  documentsToPush,
  dueNotes,
  getDocument,
  noteCounts,
  notesByDeck,
  reviewDates,
  searchCards,
  searchDecks,
  searchNotes,
  settings,
  syncCheckpoint,
  syncStatus,
  tags,
  topics,
};

/** The storage functions a screen can write with by name; each one makes every tab read again. */
export const writes = {
  archiveNote,
  changeSettings,
  createDocument,
  createNote,
  deleteDeck,
  deleteDocument,
  editNote,
  recordReviewDay,
  removeUserData,
  storePull,
  storePush,
  updateDocument,
};

type Calls = typeof reads & typeof writes;

export type ReadName = keyof typeof reads;
export type WriteName = keyof typeof writes;
export type CallArgs<N extends keyof Calls> = Calls[N] extends (db: Database, ...args: infer A) => unknown ? A : never;
export type CallResult<N extends keyof Calls> = ReturnType<Calls[N]>;
