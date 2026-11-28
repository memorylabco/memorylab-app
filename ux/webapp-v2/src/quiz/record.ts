import type { Outcome, QuizRecord } from './types';

export const rightCount = (record: Pick<QuizRecord, 'questions'>) => record.questions.filter((q) => q.outcome === 'right').length;

export const OUTCOME_WORDS: Record<Outcome, string> = {
  right: 'right',
  partly: 'partly right',
  missed: 'missed',
  skipped: 'skipped',
};

/** The quiz as the model reads it in the thread, so a question asked after it can be about any answer. */
export function recordText(record: QuizRecord): string {
  const lines = record.questions.map((q, i) => {
    const response = q.response ? `, answered "${q.response}"` : '';
    return `Q${i + 1} (from ${q.source}): "${q.question}" → ${OUTCOME_WORDS[q.outcome]}${response}. The answer: ${q.answer}`;
  });
  return [`[Quiz on "${record.title}": ${rightCount(record)} of ${record.questions.length} right]`, ...lines].join('\n');
}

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
