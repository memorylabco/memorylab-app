import { applyStudyAiChanges, undoStudyAiChanges } from '@memorylab/agent/changes';
import {
  agentCheckpoint,
  agentCheckpointWrites,
  aiMode,
  allNotes,
  archiveNote,
  archivedDecks,
  archivedNotes,
  cardExercises,
  changeAiMode,
  changeSettings,
  connectionCandidates,
  connections,
  createDocument,
  createNote,
  decks,
  decksByTopic,
  deleteAgentThread,
  deleteDeck,
  deleteDocument,
  documentsToPush,
  dueNotes,
  editNote,
  getDocument,
  graphContent,
  listedConnections,
  noteConnections,
  noteCounts,
  notesByDeck,
  notesDueToday,
  notesDueWithin,
  notesWithIds,
  pages,
  readingConnections,
  recordReviewDay,
  removeConnection,
  removeUserData,
  resumeRevising,
  reviewDates,
  reviews,
  saveAgentCheckpoint,
  saveAgentCheckpointWrites,
  saveConnection,
  saveRating,
  saveThreadCheckpoint,
  searchCards,
  searchDecks,
  searchNotes,
  settings,
  stopRevising,
  storePull,
  storePush,
  syncCheckpoint,
  tags,
  topics,
  updateDocument,
  writeLinkedNote,
  type Database,
} from '@memorylab/storage';

import { archiveContent } from '../archive/archiveContent';
import { archiveNotes, deleteNotes, moveNotes, noteIdsMatching, notesList, tagNotes, unarchiveNotes } from '../allNotes/notesList';
import { deckContent, deckSearch } from '../decks/deckContent';
import { archiveDeck, colourDeck, createDeck, moveDeck, removeDeck, renameDeck } from '../decks/deckWrites';
import { frameContent } from '../frame/frameContent';
import { saveNoteText } from '../notes/noteText';
import { notesFromPage, saveExtractedNotes } from '../pages/extract/extractStore';
import { archivePage, deletePage, movePage, pageFamily, savePageText, unarchivePage } from '../pages/pageStore';
import { quizMaterial } from '../quiz/quizMaterial';
import { saveCardFields } from '../revision/cardFields';
import { search } from '../search/searchContent';
import { studyAiThreads } from '../studyAi/threads';
import { acceptDeckSuggestion, ungroupedNotes } from '../suggestions/ungroupedNotes';
import { syncStatus } from '../sync/syncStatus';
import { removeTag, renameTag, tagList } from '../tags/tagList';
import { chooseV1Leftovers, v1LeftoversChosen, v1Offer } from '../v1Leftovers/leftovers';

/** The storage functions a screen can read by name. */
export const reads = {
  agentCheckpoint,
  agentCheckpointWrites,
  aiMode,
  allNotes,
  archiveContent,
  archivedDecks,
  archivedNotes,
  cardExercises,
  connectionCandidates,
  connections,
  deckContent,
  decks,
  decksByTopic,
  deckSearch,
  documentsToPush,
  dueNotes,
  frameContent,
  getDocument,
  graphContent,
  listedConnections,
  noteConnections,
  noteCounts,
  noteIdsMatching,
  notesByDeck,
  notesDueToday,
  notesDueWithin,
  notesFromPage,
  notesWithIds,
  notesList,
  pageFamily,
  pages,
  quizMaterial,
  readingConnections,
  reviewDates,
  reviews,
  search,
  searchCards,
  searchDecks,
  searchNotes,
  settings,
  studyAiThreads,
  syncCheckpoint,
  syncStatus,
  tagList,
  tags,
  topics,
  ungroupedNotes,
  v1LeftoversChosen,
  v1Offer,
};

/** The storage functions a screen can write with by name; each one but `unseenWrites` makes every tab read again. */
export const writes = {
  acceptDeckSuggestion,
  applyStudyAiChanges,
  archiveDeck,
  archiveNote,
  archiveNotes,
  archivePage,
  changeAiMode,
  changeSettings,
  chooseV1Leftovers,
  colourDeck,
  createDeck,
  createDocument,
  createNote,
  deleteAgentThread,
  deleteDeck,
  deleteDocument,
  deleteNotes,
  deletePage,
  editNote,
  moveDeck,
  moveNotes,
  movePage,
  recordReviewDay,
  removeConnection,
  removeDeck,
  removeTag,
  removeUserData,
  renameDeck,
  renameTag,
  resumeRevising,
  saveAgentCheckpoint,
  saveAgentCheckpointWrites,
  saveCardFields,
  saveConnection,
  saveExtractedNotes,
  saveNoteText,
  savePageText,
  saveRating,
  saveThreadCheckpoint,
  stopRevising,
  storePull,
  storePush,
  tagNotes,
  unarchiveNotes,
  unarchivePage,
  undoStudyAiChanges,
  updateDocument,
  writeLinkedNote,
};

/** Writes to the Study AI's own tables, which no screen reads and sync never sends, so they make no tab read again and start no sync. */
export const unseenWrites: ReadonlySet<string> = new Set<keyof typeof writes>([
  'saveAgentCheckpoint',
  'saveAgentCheckpointWrites',
  'deleteAgentThread',
]);

type Calls = typeof reads & typeof writes;

export type ReadName = keyof typeof reads;
export type WriteName = keyof typeof writes;
export type CallArgs<N extends keyof Calls> = Calls[N] extends (db: Database, ...args: infer A) => unknown ? A : never;
export type CallResult<N extends keyof Calls> = ReturnType<Calls[N]>;
