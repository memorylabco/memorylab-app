import type { StudyAgent } from '../agent/agent';
import type { AgentStorage } from '../agent/context';
import { contentApiUrl } from '../auth/config';
import { quizSaved } from './record';
import type { QuizRecord } from './types';

type Saver = {
  storage: AgentStorage;
  userId: string;
  idToken(forceRefresh?: boolean): Promise<string>;
  /** The thread that asked for the quiz; without one, the first save makes a thread for it. */
  threadId?: string;
  /** Settles once the run that asked for the quiz has ended, as that run saves the thread when it ends. */
  after?: Promise<unknown>;
};

/**
 * Saves a finished quiz as a Study AI thread, and saves it again in place each time `save` is called with it
 * changed. The agent, and LangChain with it, loads only once a quiz has finished.
 */
export function quizThread({ storage, userId, idToken, threadId, after }: Saver) {
  let thread: Promise<string> | undefined = threadId ? Promise.resolve(threadId) : undefined;
  let saving: Promise<string> = Promise.resolve('');
  let loaded: Promise<StudyAgent> | undefined;
  const agent = () =>
    (loaded ??= import('../studyAi/session').then(
      ({ startSession }) => startSession({ storage, userId, baseUrl: contentApiUrl, idToken }).agent,
      (error) => {
        loaded = undefined;
        throw error;
      },
    ));

  return {
    /** Resolves to the thread's id once the record is saved in it. */
    save(record: QuizRecord): Promise<string> {
      const ask = threadId ? undefined : `Quiz me on ${record.title}`;
      saving = saving
        .catch(() => '')
        .then(async () => {
          await after?.catch(() => {});
          const study = await agent();
          thread ??= study.createThread(`${record.title} quiz`);
          const id = await thread.catch((error) => {
            thread = undefined;
            throw error;
          });
          await study.recordQuiz(id, record, ask);
          quizSaved(id);
          return id;
        });
      return saving;
    },
  };
}
