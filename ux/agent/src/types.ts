import type { QuizRecord, StartedQuiz } from './quizRecord';

export type MentionType = 'note' | 'deck' | 'page' | 'topic' | 'thread';

/** Something the user @-mentioned, whose content is sent to the model with the message. */
export type MessageAttachment = {
  type: 'mention';
  id: string;
  title: string;
  contentType: MentionType;
  content?: string;
};

export type Question = { question: string; choices: string[]; correctAnswer: string };

export type QuizDifficulty = 'easy' | 'medium' | 'hard';

export type OperationAction = {
  type: string;
  label: string;
  payload?: Record<string, unknown>;
  /** What an update changes from, for a before-and-after view. */
  before?: Record<string, unknown>;
  /** The model's own words in an update's new text, when the rest of that text was the note's already. */
  wrote?: string;
};

export type OperationPlan = { description: string; actions: OperationAction[] };

/** The user's answer to an operation review: no actions declines it. */
export type OperationDecision = {
  approvedActions: OperationAction[];
  /** The answers to the turn's later reviews, which are then not asked. */
  later?: OperationDecision[];
};

/** What the agent stops to ask the user; resume it with the answer. */
export type InterruptPayload = (
  | {
      type: 'clarification';
      value: Omit<Question, 'correctAnswer'>[];
      /** The tool call that asked, which tells apart two questions of one turn worded the same. */
      call?: string;
    }
  | {
      type: 'operation-review';
      value: OperationPlan;
      index: number;
      total: number;
      /** Every review of the turn, this one included, so one card can show them all. */
      plans?: OperationPlan[];
    }
  | {
      type: 'quiz-question';
      value: { question: Omit<Question, 'correctAnswer'>; correctAnswer: string; index: number; total: number };
    }
) & {
  /** The stop that asked it, so an answer can go to that stop alone. */
  id?: string;
};

/** A note the agent drafted, which saves nothing. Each version of a draft has its own id. */
export type DraftedNote = {
  id: string;
  /** The earlier version this one changes, from an earlier answer. */
  replaces?: string;
  title: string;
  content: string;
  /** One of the user's decks, or null. */
  deckId: string | null;
  /** Only tags the user's notes already have. */
  tags: string[];
} & ({ flashcard: { front: string; back: string; hint: string }; cloze?: never } | { cloze: { text: string }; flashcard?: never });

/** What the user did with a draft: saved it as a note, removed it, or undid either. */
export type DraftMark = { status: 'saved'; noteId: string } | { status: 'removed' } | { status: 'drafted' };

/** The note a draft was saved as, which the user may have edited first. `deck` is its deck's title, or null. */
export type SavedAs = { title: string; deck: string | null };

export type Draft = DraftedNote & DraftMark;

export type ReadSource = { id: string; title: string; page?: true };

/** A thread's history, as a screen shows it. */
export type Message =
  | { role: 'user'; content: string; attachments?: MessageAttachment[] }
  | {
      role: 'assistant';
      content: string;
      /** The notes and pages whose text the model was given for this answer, with the question or by its tools, in order. */
      read?: ReadSource[];
      /** True when it was given no text, but its tools looked through the user's notes, as to list their titles. */
      looked?: true;
      /** True when the thread still holds text or titles of the user's that an earlier message was given. */
      seenEarlier?: true;
      /** The notes drafted for this answer, as drafted then, each with what the user did with it. */
      drafts?: Draft[];
    }
  | {
      role: 'quiz-result';
      content: string;
      question: Omit<Question, 'correctAnswer'>;
      correctAnswer: string;
      userAnswer: string;
      index: number;
      total: number;
    }
  | {
      role: 'operation-result';
      content: string;
      plan: OperationPlan;
      /** The change as it was proposed, when the user edited it or it was made to fewer notes. */
      proposed?: OperationPlan;
      approved: boolean;
      index: number;
      total: number;
      /** The batch an approved change was applied in. */
      batch?: string;
      /** True when the batch couldn't be saved, so nothing was changed. */
      failed?: boolean;
      /** True when an approved change's tool failed, or found nothing to change. */
      unchanged?: boolean;
    }
  | { role: 'clarification-result'; content: string; question: string; answer: string }
  /** A quiz opened in its own card. `finished` is true once the thread holds the result of a later one on the same. */
  | ({ role: 'quiz-started'; content: string; finished?: true } & StartedQuiz)
  | { role: 'quiz-summary'; content: string; record: QuizRecord };
