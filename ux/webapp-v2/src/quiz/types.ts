/** The Questions switch: choices for facts and typed why and how, all choices, or all typed. */
export type QuizMode = 'mixed' | 'quick' | 'words';

/** What a quiz covers. `total` is how many questions were asked for in chat. */
export type QuizScope =
  | { kind: 'note'; noteId: string; total?: number }
  | { kind: 'deck'; deckId: string; total?: number }
  | { kind: 'page'; pageId: string; total?: number }
  /** `sourceId` is the note or page the text was selected in. */
  | { kind: 'selection'; text: string; sourceId?: string }
  /** The notes the model picked in chat, by id or, failing that, by title. */
  | { kind: 'notes'; topic: string; notes: { id?: string; title: string }[]; total?: number };

export type MaterialKind = 'note' | 'page' | 'selection';

export type MaterialItem = { id: string; kind: MaterialKind; title: string; content: string; hasFlashcard: boolean };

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
  card: { front: string; back: string };
};

export type Outcome = 'right' | 'partly' | 'missed' | 'skipped';

export type MarkPoint = { kind: 'got' | 'missed' | 'wrong' | 'so'; text: string };

/** A finished quiz as its Study AI thread keeps it. Nothing else of it is stored. */
export type QuizRecord = {
  id: string;
  title: string;
  scope: QuizScope;
  mode: QuizMode;
  questions: { question: string; source: string; outcome: Outcome; response?: string; answer: string }[];
  cards: number;
};
