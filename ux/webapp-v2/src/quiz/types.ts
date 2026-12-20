export type { Outcome, QuizMode, QuizRecord, QuizScope } from '@memorylab/agent/quizRecord';

export type MaterialKind = 'note' | 'page' | 'selection';

export type MaterialItem = { id: string; kind: MaterialKind; title: string; content: string };

export type OtherNote = { id: string; title: string; content: string };

/** What the questions are written from, and the notes their wrong options may be drawn from. */
export type QuizMaterial = {
  title: string;
  /** "from 2 notes", "from the page" or "from your selection". */
  from: string;
  count: number;
  items: MaterialItem[];
  others: OtherNote[];
};

export type QuizOption = { text: string; correct: boolean; why: string };

export type QuizQuestion = {
  kind: 'fact' | 'reason';
  question: string;
  topic: string;
  source: MaterialItem;
  answer: string;
  explanation: string;
  options: QuizOption[];
};

export type MarkPoint = { kind: 'got' | 'missed' | 'wrong' | 'so'; text: string };
