import type { BaseMessage } from '@langchain/core/messages';
import { Annotation, messagesStateReducer } from '@langchain/langgraph';

import type { QuizDifficulty } from './types';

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

const replace = <T>(initial: () => T) => Annotation<T>({ reducer: (_, next) => next, default: initial });

// A thread's checkpoint holds these channels by name, so a thread the extension wrote opens here, and the reverse.
export const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({ reducer: messagesStateReducer, default: () => [] }),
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
