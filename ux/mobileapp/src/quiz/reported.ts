import { formatOf, pointsOf, sentence, verdict, type QuizAnswer, type QuizMode, type QuizQuestion } from '@memorylab/agent/quiz';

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
