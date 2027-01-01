import type { QuizQuestion } from './quiz/types';

/** The Questions switch: choices for facts and typed why and how, all choices, or all typed. */
export type QuizMode = 'mixed' | 'quick' | 'words';

/** What a quiz covers. `total` is how many questions were asked for in chat. */
export type QuizScope =
  | { kind: 'note'; noteId: string; total?: number }
  /** `noteIds` are the notes already drawn from the deck, as a quiz covers only some of a big one. */
  | { kind: 'deck'; deckId: string; noteIds?: string[]; total?: number }
  | { kind: 'page'; pageId: string; total?: number }
  /** `sourceId` is the note or page the text was selected in. */
  | { kind: 'selection'; text: string; sourceId?: string }
  /** The notes the model picked in chat, by id or, failing that, by title. */
  | { kind: 'notes'; topic: string; notes: { id?: string; title: string }[]; total?: number };

/** A quiz opened in its own card, as the thread that asked for it keeps it. */
export type StartedQuiz = { title: string; scope: QuizScope };

export type Outcome = 'right' | 'partly' | 'missed' | 'skipped';

/** What asks a question again, besides its words and answer, with the note or page it came from but not its text. */
type KeptQuestion = Pick<QuizQuestion, 'kind' | 'topic' | 'explanation' | 'options'> & { source: Omit<QuizQuestion['source'], 'content'> };

/** A finished quiz as its Study AI thread keeps it. Nothing else of it is stored. */
export type QuizRecord = {
  id: string;
  title: string;
  scope: QuizScope;
  mode: QuizMode;
  /** Missing on a quiz saved before it was kept. */
  finishedAt?: number;
  questions: {
    question: string;
    source: string;
    outcome: Outcome;
    response?: string;
    answer: string;
    /** Missing on a quiz saved before it was kept. */
    again?: KeptQuestion;
  }[];
};

export const rightCount = (record: Pick<QuizRecord, 'questions'>) => record.questions.filter((q) => q.outcome === 'right').length;

const OUTCOME_WORDS: Record<Outcome, string> = {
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

const MODE_WORDS: Record<QuizMode, string> = { mixed: 'mixed', quick: 'quick check', words: 'own words' };

const capital = (words: string) => words[0]!.toUpperCase() + words.slice(1);

/** A finished quiz as its result shows it: "Quiz · 3 questions · mixed". */
export function quizLabel({ questions, mode }: QuizRecord) {
  return `Quiz · ${questions.length} question${questions.length === 1 ? '' : 's'} · ${MODE_WORDS[mode]}`;
}

/** Every question's outcome in order, for a screen reader: "Right, missed, skipped". */
export const outcomesSaid = (record: QuizRecord) => capital(record.questions.map((q) => OUTCOME_WORDS[q.outcome]).join(', '));

/** How one question went, with what was answered. */
export function outcomeSaid({ outcome, response }: Pick<QuizRecord['questions'][number], 'outcome' | 'response'>) {
  const words = capital(OUTCOME_WORDS[outcome]);
  return response ? `${words}: “${response}”` : words;
}
