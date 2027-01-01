import type { MarkPoint, Outcome, QuizMaterial, QuizMode, QuizQuestion, QuizRecord, QuizScope } from './types';

export type QuizFormat = 'choices' | 'typed';

export type QuizAnswer = {
  choicesShown: boolean;
  typed: string;
  picked?: number;
  /** How the question was answered, kept when the switch changes after. */
  as?: QuizFormat;
  outcome?: Outcome;
  points?: MarkPoint[];
  marking: boolean;
  markFailed: boolean;
};

export const NO_ANSWER: QuizAnswer = { choicesShown: false, typed: '', marking: false, markFailed: false };

/** The Questions switch, as it is shown. */
export const QUIZ_MODES: { mode: QuizMode; label: string; hint: string; formats: string }[] = [
  { mode: 'mixed', label: 'Mixed', hint: 'Choices for facts, your own words for why and how', formats: 'Mixed formats' },
  { mode: 'quick', label: 'Quick check', hint: 'All multiple choice', formats: 'Multiple choice' },
  { mode: 'words', label: 'Own words', hint: 'All in your own words', formats: 'Your own words' },
];

export function formatOf(question: QuizQuestion, mode: QuizMode, answer: QuizAnswer): QuizFormat {
  if (answer.as) return answer.as;
  if (answer.choicesShown || mode === 'quick') return 'choices';
  if (mode === 'words') return 'typed';
  return question.kind === 'fact' ? 'choices' : 'typed';
}

/** The answer with a choice picked; a right one counts only partly once the choices were asked for. */
export function withPick(question: QuizQuestion, answer: QuizAnswer, picked: number): QuizAnswer {
  const correct = question.options[picked]!.correct;
  return { ...answer, picked, as: 'choices', outcome: correct ? (answer.choicesShown ? 'partly' : 'right') : 'missed' };
}

export const skipped = (answer: QuizAnswer, format: QuizFormat): QuizAnswer => ({ ...answer, as: format, outcome: 'skipped' });

/** The answer as "I was right" leaves it. */
export const countedRight = (answer: QuizAnswer): QuizAnswer => ({ ...answer, outcome: 'right', points: [] });

/** The answer once its marking ends, with the mark or, without one, as failed. One given another way meanwhile stands. */
export function withMark(answer: QuizAnswer, mark?: { outcome: Outcome; points: MarkPoint[] }): QuizAnswer {
  if (answer.outcome !== undefined) return { ...answer, marking: false };
  return mark ? { ...answer, marking: false, as: 'typed', ...mark } : { ...answer, marking: false, markFailed: true };
}

export function verdict(answer: QuizAnswer) {
  switch (answer.outcome) {
    case 'right':
      return 'Right';
    case 'partly':
      return answer.as === 'choices' ? 'Right, with choices' : 'Partly right';
    case 'missed':
      return 'Not quite';
    default:
      return 'Here’s the answer';
  }
}

export type AnswerPoint = { kind: MarkPoint['kind'] | 'info'; lead: string; text: string };

const LEADS: Record<MarkPoint['kind'], string> = { got: 'Got it:', missed: 'Missed:', wrong: 'Not quite:', so: 'So:' };

/** What is said under the verdict on an answer. */
export function pointsOf(question: QuizQuestion, answer: QuizAnswer): AnswerPoint[] {
  const theAnswer: AnswerPoint = { kind: 'info', lead: 'The answer:', text: question.explanation };
  if (answer.outcome === 'skipped') return [theAnswer];
  if (answer.outcome === 'right' || (answer.as === 'choices' && answer.outcome === 'partly')) {
    return [{ kind: 'got', lead: 'Right:', text: question.explanation }];
  }
  if (answer.as === 'choices' || !answer.points?.length) return [theAnswer];
  return answer.points.map((point) => ({ kind: point.kind, lead: LEADS[point.kind], text: point.text }));
}

/** How far a quiz has got: for a screen reader, and as the tally shown once a question is answered. */
export function quizProgress(answers: QuizAnswer[], index: number) {
  const right = answers.filter((answer) => answer.outcome === 'right').length;
  const done = answers.filter((answer) => answer.outcome).length;
  return {
    said: `Question ${Math.min(index + 1, answers.length)} of ${answers.length}. ${right} right so far.`,
    tally: done === 0 ? undefined : `${right} right · ${done - right} to work on`,
  };
}

/** What leaving a quiz unsaved loses: the answers given, those typed and not checked included. */
export function answersToLose(answers: QuizAnswer[]) {
  const count = answers.filter((answer) => answer.outcome || answer.typed.trim()).length;
  return count === 0 ? undefined : count === 1 ? 'Your answer won’t be saved.' : `Your ${count} answers won’t be saved.`;
}

/** A finished quiz's score, what went well and how many gaps there are, and which questions they are. */
export function quizSummary(questions: QuizQuestion[], answers: QuizAnswer[]) {
  const gaps = questions.map((_, i) => i).filter((i) => answers[i]?.outcome !== 'right');
  const strong = questions.filter((_, i) => answers[i]?.outcome === 'right').map((question) => question.topic);
  const gapLine =
    gaps.length === 0 ? 'No gaps this time.' : gaps.length === 1 ? 'One gap to work on.' : `${gaps.length} gaps to work on.`;
  return {
    score: `${strong.length} of ${questions.length} right`,
    line: (strong.length ? `Strong on ${strong.join(' and ')}. ` : '') + gapLine,
    gaps,
  };
}

/** A finished quiz as its thread keeps it. */
export function quizRecord({
  id,
  material,
  scope,
  mode,
  questions,
  answers,
  finishedAt,
}: {
  id: string;
  material: QuizMaterial;
  scope: QuizScope;
  mode: QuizMode;
  questions: QuizQuestion[];
  answers: QuizAnswer[];
  finishedAt: number;
}): QuizRecord {
  return {
    id,
    title: material.title,
    scope,
    mode,
    finishedAt,
    questions: questions.map((question, i) => {
      const answer = answers[i]!;
      const response =
        answer.as === 'typed'
          ? answer.typed.trim()
          : answer.picked !== undefined
            ? question.options[answer.picked]?.text
            : undefined;
      return {
        question: question.question,
        source: question.source.title,
        outcome: answer.outcome ?? 'skipped',
        ...(response && answer.outcome !== 'skipped' ? { response } : {}),
        answer: question.answer,
        again: {
          kind: question.kind,
          topic: question.topic,
          explanation: question.explanation,
          options: question.options,
          source: { id: question.source.id, kind: question.source.kind, title: question.source.title },
        },
      };
    }),
  };
}
