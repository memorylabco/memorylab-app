import {
  formatOf,
  outcomeSaid,
  pointsOf,
  sentence,
  verdict,
  type QuizAnswer,
  type QuizMode,
  type QuizQuestion,
  type QuizRecord,
} from '@memorylab/agent/quiz';

import type { Reported } from '@/report/Report';

/** A question as it shows, so without its answer until that is given, then with what is said of it. */
export function reportedQuestion(question: QuizQuestion, mode: QuizMode, answer: QuizAnswer): Reported {
  const marked = answer.outcome !== undefined;
  const choices = question.options.map((option, i) => {
    if (marked && option.correct) return `- ${option.text} (the right answer)`;
    return marked && answer.picked === i && option.why ? `- ${option.text}: ${sentence(option.why)}` : `- ${option.text}`;
  });
  const said = [verdict(answer), ...pointsOf(question, answer).map(({ lead, text }) => `${lead} ${sentence(text)}`)];
  const parts = [
    question.question,
    ...(formatOf(question, mode, answer) === 'choices' ? [choices.join('\n')] : []),
    ...(marked ? [said.join('\n')] : []),
  ];
  const given = answer.as === 'typed' ? answer.typed : answer.picked !== undefined ? question.options[answer.picked]?.text : undefined;
  return { kind: 'quizQuestion', text: parts.join('\n\n'), ...(marked && answer.outcome !== 'skipped' && given ? { message: given } : {}) };
}

/** A finished quiz's question as its conversation lists it. Its answer can say what the quiz never showed. */
export function reportedResult({ question, outcome, answer, response }: QuizRecord['questions'][number]): Reported {
  const said = [
    outcomeSaid({ outcome }),
    ...(outcome === 'right' ? [] : [`The answer: ${sentence(answer)}`]),
  ];
  return { kind: 'quizQuestion', text: `${question}\n\n${said.join('\n')}`, ...(response ? { message: response } : {}) };
}
