import { aiClient, createStudyAgent, databaseStorage, threadTitle, type AgentStorage, type ApiFetch, type Draft } from '@memorylab/agent';
import { createNote, deleteDocument, getDocument, type NoteFields } from '@memorylab/storage';
import { randomUUID } from 'expo-crypto';

import { appDatabase } from '@/storage/appDatabase';
import { contentWritten } from '@/storage/useContent';

function appStorage(): AgentStorage {
  const storage = databaseStorage(appDatabase());
  return {
    read: storage.read,
    async write(name, ...args) {
      const result = await storage.write(name, ...args);
      contentWritten();
      return result;
    },
  };
}

/** Study AI for the signed-in user, which only drafts notes: nothing is saved until the user saves a draft. */
export function startStudyAi(userId: string, send: ApiFetch) {
  const ai = aiClient(send);
  const storage = appStorage();
  const agent = createStudyAgent({ storage, userId: () => userId, ai }, { drafting: true });
  return {
    agent,
    /** Names a new thread after its first message. */
    async nameThread(threadId: string, message: string) {
      const name = await threadTitle(ai, message);
      await storage.write('updateDocument', userId, threadId, { name });
    },
    async dropThread(threadId: string) {
      await storage.write('deleteDocument', userId, threadId);
    },
    /** Saves a draft as a note with the fields given, and keeps in the thread that it was saved. */
    async saveDraft(threadId: string, draft: Draft, fields: NoteFields) {
      const noteId = randomUUID();
      createNote(appDatabase(), userId, noteId, fields);
      contentWritten();
      try {
        await agent.markDraft(threadId, draft.id, { status: 'saved', noteId });
      } catch (error) {
        deleteDocument(appDatabase(), userId, noteId);
        contentWritten();
        throw error;
      }
    },
    async removeDraft(threadId: string, draft: Draft) {
      await agent.markDraft(threadId, draft.id, { status: 'removed' });
    },
    /** Puts a saved or removed draft back as drafted, deleting the note it was saved as. */
    async undoDraft(threadId: string, draft: Draft) {
      await agent.markDraft(threadId, draft.id, { status: 'drafted' });
      if (draft.status !== 'saved' || !getDocument(appDatabase(), userId, draft.noteId)) return;
      try {
        deleteDocument(appDatabase(), userId, draft.noteId);
        contentWritten();
      } catch (error) {
        await agent.markDraft(threadId, draft.id, { status: 'saved', noteId: draft.noteId });
        throw error;
      }
    },
  };
}

export type StudyAiSession = ReturnType<typeof startStudyAi>;
