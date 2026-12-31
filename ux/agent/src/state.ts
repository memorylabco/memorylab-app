import type { BaseMessage } from '@langchain/core/messages';
import { Annotation, messagesStateReducer } from '@langchain/langgraph';

import type { OperationPlan, QuizDifficulty } from './types';

type QuizNote = { title: string; content: string };

export type QuizSession = {
  topic: string;
  notes: QuizNote[];
  /** Shuffled once when the quiz starts, and taken in turn. */
  shuffledNotes: QuizNote[];
  total: number;
  index: number;
  difficulty: QuizDifficulty;
  history: { question: string; correct: boolean }[];
};

export type QuizQuestion = { question: string; choices: string[]; correctAnswer: string; index: number; total: number };

/**
 * A turn's changes as they are put to the user, worked out once, so an approval reaches only the call it was given for
 * and what runs is what was shown. `calls` are reviewed in order, each with the arguments that do what its plan shows, and
 * `leftOut`, what the model is told of the notes those leave out.
 * `settled` holds the answer to each call that isn't run: one refused, or one that would change nothing.
 */
export type PendingReview = {
  calls: { id: string; plan: OperationPlan; args: Record<string, unknown>; leftOut?: Record<string, unknown> }[];
  settled: Record<string, string>;
};

const replace = <T>(initial: () => T) => Annotation<T>({ reducer: (_, next) => next, default: initial });

// A thread's checkpoint holds these channels by name, so a thread the extension wrote opens here, and the reverse.
export const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({ reducer: messagesStateReducer, default: () => [] }),
  // Null in a thread an earlier release left waiting, as well as between turns.
  pendingReview: replace<PendingReview | null>(() => null),
  // Write tool calls the user declined, which the tools node answers without running.
  pendingDeclinedIds: replace<string[]>(() => []),
  pendingQuiz: replace<QuizSession | null>(() => null),
  // The question asked, kept so a replay after the user answers evaluates the same one.
  pendingQuizQuestion: replace<QuizQuestion | null>(() => null),
  // Review results, appended after the tool messages so each tool call still has its answer next.
  pendingOperationResults: replace<BaseMessage[]>(() => []),
  // Fields the user edited in a review, by tool call id.
  pendingArgOverrides: replace<Record<string, Record<string, unknown>>>(() => ({})),
});

export type AgentStateType = typeof AgentState.State;
