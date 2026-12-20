export { OUTCOME_WORDS, rightCount } from '@memorylab/agent/quizRecord';

type Listener = (threadId: string) => void;

const listeners = new Set<Listener>();

/** Tells an open Study AI panel that a quiz was saved in a thread, which it may be showing. */
export function quizSaved(threadId: string) {
  for (const listener of listeners) listener(threadId);
}

export function onQuizSaved(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
