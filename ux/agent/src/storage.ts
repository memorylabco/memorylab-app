import {
  agentCheckpoint,
  agentCheckpointWrites,
  allNotes,
  archivedDecks,
  archivedNotes,
  archiveNote,
  connectionCandidates,
  createDocument,
  createNote,
  decks,
  decksByTopic,
  deleteAgentThread,
  deleteDocument,
  getDocument,
  listedConnections,
  notesByDeck,
  notesFromDrafts,
  pages,
  saveAgentCheckpoint,
  saveAgentCheckpointWrites,
  saveThreadCheckpoint,
  topics,
  updateDocument,
  type Database,
} from '@memorylab/storage';

import { applyStudyAiChanges, applyStudyAiTurn, startStudyAiTurn, studyAiTurn } from './changes';

/** The storage functions the agent reads with by name. */
export const agentReads = {
  agentCheckpoint,
  agentCheckpointWrites,
  allNotes,
  archivedDecks,
  archivedNotes,
  connectionCandidates,
  decks,
  decksByTopic,
  getDocument,
  listedConnections,
  notesByDeck,
  notesFromDrafts,
  pages,
  studyAiTurn,
  topics,
};

/** The storage functions the agent writes with by name. */
export const agentWrites = {
  applyStudyAiChanges,
  applyStudyAiTurn,
  archiveNote,
  createDocument,
  createNote,
  deleteAgentThread,
  deleteDocument,
  saveAgentCheckpoint,
  saveAgentCheckpointWrites,
  saveThreadCheckpoint,
  startStudyAiTurn,
  updateDocument,
};

type Reads = typeof agentReads;
type Writes = typeof agentWrites;
type Args<F> = F extends (db: Database, ...args: infer A) => unknown ? A : never;

/** The agent's storage calls, by name: each runs the storage function of that name, where the app keeps its database. */
export type AgentStorage = {
  read<N extends keyof Reads>(name: N, ...args: Args<Reads[N]>): Promise<ReturnType<Reads[N]>>;
  write<N extends keyof Writes>(name: N, ...args: Args<Writes[N]>): Promise<ReturnType<Writes[N]>>;
};

type StorageFunction = (db: Database, ...args: unknown[]) => unknown;

/** Runs the agent's storage calls on a database in this thread, each write in its own transaction. */
export function databaseStorage(db: Database): AgentStorage {
  return {
    read: async (name, ...args) => (agentReads[name] as StorageFunction)(db, ...args) as never,
    write: async (name, ...args) =>
      db.transaction((tx) => (agentWrites[name] as StorageFunction)(tx as unknown as Database, ...args)) as never,
  };
}
