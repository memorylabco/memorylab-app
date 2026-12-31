import {
  aiClient,
  createStudyAgent,
  databaseStorage,
  threadTitle,
  type AgentStorage,
  type ApiFetch,
  type Draft,
  type DraftMark,
} from '@memorylab/agent';
import { createNote, deleteDocument, getDocument, type NoteFields } from '@memorylab/storage';
import { randomUUID } from 'expo-crypto';

import { appDatabase } from '@/storage/appDatabase';
import { contentWritten } from '@/storage/useContent';
import { forgetOldAnswers } from '@/writing/keptWriting';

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

/** Study AI for the signed-in user, which answers from their notes and drafts new ones: nothing is saved until the user saves a draft. */
export function startStudyAi(userId: string, send: ApiFetch) {
  const ai = aiClient(send);
  const storage = appStorage();
  const agent = createStudyAgent({ storage, userId: () => userId, ai, api: send }, { drafting: true });
  return {
    agent,
    /** Names a new thread after its first message. */
    async nameThread(threadId: string, message: string) {
      const name = await threadTitle(ai, message);
      await storage.write('updateDocument', userId, threadId, { name });
    },
    /** Forgets the answers half-written in a thread, but for that to the question it waits on. */
    forgetOldAnswers: (threadId: string, questionId: string | undefined) => forgetOldAnswers(appDatabase(), userId, threadId, questionId),
    async dropThread(threadId: string) {
      await storage.write('deleteDocument', userId, threadId);
    },
    /** Saves a draft as a note with the fields given, and keeps in the thread that it was saved. */
    async saveDraft(threadId: string, draft: Draft, fields: NoteFields): Promise<DraftMark> {
      const noteId = randomUUID();
      createNote(appDatabase(), userId, noteId, fields);
      contentWritten();
      const mark: DraftMark = { status: 'saved', noteId };
      const deck = typeof fields.topicId === 'string' ? getDocument(appDatabase(), userId, fields.topicId) : undefined;
      try {
        await agent.markDraft(threadId, draft.id, mark, { title: fields.title, deck: deck ? String(deck.title) : null });
      } catch (error) {
        deleteDocument(appDatabase(), userId, noteId);
        contentWritten();
        throw error;
      }
      return mark;
    },
    async removeDraft(threadId: string, draft: Draft): Promise<DraftMark> {
      const mark: DraftMark = { status: 'removed' };
      await agent.markDraft(threadId, draft.id, mark);
      return mark;
    },
    /** Puts a saved or removed draft back as drafted, deleting the note it was saved as. */
    async undoDraft(threadId: string, draft: Draft): Promise<DraftMark> {
      const mark: DraftMark = { status: 'drafted' };
      await agent.markDraft(threadId, draft.id, mark);
      if (draft.status !== 'saved' || !getDocument(appDatabase(), userId, draft.noteId)) return mark;
      try {
        deleteDocument(appDatabase(), userId, draft.noteId);
        contentWritten();
      } catch (error) {
        await agent.markDraft(threadId, draft.id, { status: 'saved', noteId: draft.noteId });
        throw error;
      }
      return mark;
    },
  };
}

export type StudyAiSession = ReturnType<typeof startStudyAi>;
