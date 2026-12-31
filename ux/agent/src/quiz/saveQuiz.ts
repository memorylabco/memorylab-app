import type { StudyAgent } from '../agent';
import type { QuizRecord } from './types';

type Listener = (threadId: string) => void;

const listeners = new Set<Listener>();

/** Tells an open Study AI that a quiz was saved in a thread, which it may be showing. */
export function onQuizSaved(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type Saver = {
  /** Loads the agent, and LangChain with it. */
  agent(): Promise<Pick<StudyAgent, 'createThread' | 'recordQuiz'>>;
  /** The thread that asked for the quiz; without one, the first save makes a thread for it. */
  threadId?: string;
  /** Settles once the run that asked for the quiz has ended, as that run saves the thread when it ends. */
  after?: Promise<unknown>;
};

/**
 * Saves a finished quiz as a Study AI thread, and saves it again in place each time `save` is called with it
 * changed. The agent loads only once a quiz has finished.
 */
export function quizThread({ agent, threadId, after }: Saver) {
  let thread: Promise<string> | undefined = threadId ? Promise.resolve(threadId) : undefined;
  let saving: Promise<string> = Promise.resolve('');
  let loaded: ReturnType<Saver['agent']> | undefined;
  const load = () =>
    (loaded ??= agent().catch((error) => {
      loaded = undefined;
      throw error;
    }));

  return {
    /** Resolves to the thread's id once the record is saved in it. */
    save(record: QuizRecord): Promise<string> {
      const ask = threadId ? undefined : `Quiz me on ${record.title}`;
      saving = saving
        .catch(() => '')
        .then(async () => {
          await after?.catch(() => {});
          const study = await load();
          thread ??= study.createThread(`${record.title} quiz`);
          const id = await thread.catch((error) => {
            thread = undefined;
            throw error;
          });
          await study.recordQuiz(id, record, ask);
          for (const listener of listeners) listener(id);
          return id;
        });
      return saving;
    },
  };
}
