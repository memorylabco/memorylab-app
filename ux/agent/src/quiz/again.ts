import { shuffle } from './questions';
import type { MaterialItem, QuizQuestion, QuizRecord } from './types';

type Kept = QuizRecord['questions'][number];

/** A question of a finished quiz that can be asked again. */
export type MissedQuestion = Kept & { again: NonNullable<Kept['again']> };

/** A finished quiz's questions not answered right, without those an earlier version kept too little of to ask again. */
export const missedQuestions = (record: QuizRecord): MissedQuestion[] =>
  record.questions.filter((question): question is MissedQuestion => question.outcome !== 'right' && question.again !== undefined);

/** The question as the quiz asked it, its choices in a new order, with the text its note or page has now. */
export function questionAgain({ question, answer, again }: MissedQuestion, content: string): QuizQuestion {
  const source: MaterialItem = { ...again.source, content };
  return { ...again, question, answer, source, options: shuffle(again.options) };
}
