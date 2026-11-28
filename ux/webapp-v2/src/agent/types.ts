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
};

export type OperationPlan = { description: string; actions: OperationAction[] };

/** The user's answer to an operation review: no actions declines it. */
export type OperationDecision = { approvedActions: OperationAction[] };

/** What the agent stops to ask the user; resume it with the answer. */
export type InterruptPayload =
  | { type: 'clarification'; value: Omit<Question, 'correctAnswer'>[] }
  | { type: 'operation-review'; value: OperationPlan; index: number; total: number }
  | {
      type: 'quiz-question';
      value: { question: Omit<Question, 'correctAnswer'>; correctAnswer: string; index: number; total: number };
    };

/** A thread's history, as a screen shows it. */
export type Message =
  | { role: 'user'; content: string; attachments?: MessageAttachment[] }
  | { role: 'assistant'; content: string }
  | {
      role: 'quiz-result';
      content: string;
      question: Omit<Question, 'correctAnswer'>;
      correctAnswer: string;
      userAnswer: string;
      index: number;
      total: number;
    }
  | { role: 'operation-result'; content: string; plan: OperationPlan; approved: boolean; index: number; total: number }
  | { role: 'clarification-result'; content: string; question: string; answer: string };
