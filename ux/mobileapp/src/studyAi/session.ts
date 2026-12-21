import { aiClient, createStudyAgent, databaseStorage, threadTitle, type AgentStorage, type ApiFetch } from '@memorylab/agent';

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
  };
}

export type StudyAiSession = ReturnType<typeof startStudyAi>;
