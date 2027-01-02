import {
  aiClient,
  createStudyAgent,
  databaseStorage,
  threadTitle,
  WRITE_TOOLS,
  type AgentStorage,
  type ApiFetch,
  type Draft,
  type DraftMark,
} from '@memorylab/agent';
import { applyStudyAiChanges, undoStudyAiChanges, type AppliedChange, type AppliedTurn } from '@memorylab/agent/changes';
import { createNote, deleteDocument, getDocument, notesFromDrafts, type Database, type NoteFields } from '@memorylab/storage';
import { randomUUID } from 'expo-crypto';

import { draftOf, noteFields, type NoteDraft } from '@/capture/draft';
import { appDatabase } from '@/storage/appDatabase';
import { contentWritten } from '@/storage/useContent';
import { forgetOldAnswers, forgetWriting } from '@/writing/keptWriting';
import { countChanges } from './changedNotes';
import { noteDraftOf } from './draftNotes';

function appStorage(): AgentStorage {
  const storage = databaseStorage(appDatabase());
  return {
    read: storage.read,
    async write(name, ...args) {
      const result = await storage.write(name, ...args);
      if (name === 'applyStudyAiTurn') countChanges((result as AppliedTurn).changes);
      contentWritten();
      return result;
    },
  };
}

// A new note is a draft to save.
const writes = [...WRITE_TOOLS].filter((name) => name !== 'create_note');

/**
 * Study AI for the signed-in user, which answers from their notes, drafts new ones and changes others: nothing is saved
 * until the user saves a draft or approves a change.
 */
export function startStudyAi(userId: string, send: ApiFetch) {
  const ai = aiClient(send);
  const storage = appStorage();
  const agent = createStudyAgent({ storage, userId: () => userId, ai, api: send }, { drafting: true, writes });
  return {
    agent,
    /** Names a new thread after its first message. */
    async nameThread(threadId: string, message: string) {
      const name = await threadTitle(ai, message);
      await storage.write('updateDocument', userId, threadId, { name });
    },
    /** Saves a new note and forgets what was kept of its form, and gives what Undo needs to take the note back. */
    saveNote(noteId: string, fields: NoteFields, place: string): AppliedChange[] {
      const changes = appDatabase().transaction((tx) => {
        const db = tx as unknown as Database;
        forgetWriting(db, userId, place);
        return applyStudyAiChanges(db, userId, [{ name: 'createNote', args: [userId, noteId, fields] }]);
      });
      contentWritten();
      return changes;
    },
    /** Puts back what an applied turn of changes replaced, and says how many notes it left, as they were edited since. */
    undoChanges(changes: AppliedChange[]) {
      const undone = appDatabase().transaction((tx) => undoStudyAiChanges(tx as unknown as Database, userId, changes));
      countChanges(changes);
      contentWritten();
      return undone;
    },
    /** Forgets the answers half-written in a thread, but for that to what it waits on. */
    forgetOldAnswers: (threadId: string, questionId: string | undefined) => forgetOldAnswers(appDatabase(), userId, threadId, questionId),
    async dropThread(threadId: string) {
      await storage.write('deleteDocument', userId, threadId);
    },
    /**
     * Saves a draft as a note with the fields given, and keeps in the thread that it was saved. A draft another device
     * saved takes that note, unless it was edited here to say something else.
     */
    async saveDraft(threadId: string, draft: Draft, fields: NoteFields): Promise<DraftMark> {
      const db = appDatabase();
      const writes = (note: NoteDraft) => JSON.stringify(noteFields(note)) === JSON.stringify(fields);
      const edited = !writes(noteDraftOf(draft));
      const notes = notesFromDrafts(db, userId, [draft.id]).flatMap(({ id }) => getDocument(db, userId, id) ?? []);
      const saved = notes.find((note) => !edited || writes(draftOf(note)));
      const studyAiCard = draft.flashcard ? { flashcard: draft.flashcard } : { cloze: { title: '', text: draft.cloze.text } };
      const note = saved ?? createNote(db, userId, randomUUID(), { ...fields, draftId: draft.id, captureMethod: 'studyAi', studyAiCard });
      contentWritten();
      const mark: DraftMark = { status: 'saved', noteId: note.id };
      const deck = typeof note.topicId === 'string' ? getDocument(db, userId, note.topicId) : undefined;
      try {
        await agent.markDraft(threadId, draft.id, mark, { title: String(note.title), deck: deck ? String(deck.title) : null });
      } catch (error) {
        // The note says which draft it is, so the thread is told with its next message.
        console.error('The conversation couldn’t keep that a draft was saved.', error);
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
