import { useId, useState } from 'react';

import { useOnline } from '../frame/frameData';
import { useQuiz } from './QuizProvider';
import { OUTCOME_WORDS, rightCount } from './record';
import type { QuizRecord } from './types';
import './QuizResult.css';

const MODE_WORDS: Record<QuizRecord['mode'], string> = { mixed: 'mixed', quick: 'quick check', words: 'own words' };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** A finished quiz in its Study AI thread. */
export function QuizResult({ record }: { record: QuizRecord }) {
  const quiz = useQuiz();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const answers = useId();
  const outcomes = record.questions.map((question) => OUTCOME_WORDS[question.outcome]);
  return (
    <section className="quiz-result" aria-label={`${record.title} quiz result`}>
      <span className="quiz-result-label">{`Quiz · ${plural(record.questions.length, 'question')} · ${MODE_WORDS[record.mode]}`}</span>
      <span className="quiz-result-score">{`${rightCount(record)} of ${record.questions.length} right`}</span>
      <div
        role="img"
        aria-label={outcomes.join(', ').replace(/^./, (first) => first.toUpperCase())}
        className="quiz-result-segments"
        style={{ gridTemplateColumns: `repeat(${record.questions.length}, minmax(0, 1fr))` }}
      >
        {record.questions.map((question, i) => (
          <span key={i} data-outcome={question.outcome} />
        ))}
      </div>
      {record.cards > 0 && <span className="quiz-result-cards">{`${plural(record.cards, 'flashcard')} added`}</span>}
      {open && (
        <ol id={answers} className="quiz-result-answers">
          {record.questions.map((question, i) => (
            <li key={i}>
              <span className="quiz-result-question">{question.question}</span>
              <span className="quiz-result-outcome" data-outcome={question.outcome}>
                {question.response
                  ? `${OUTCOME_WORDS[question.outcome]}: “${question.response}”`
                  : OUTCOME_WORDS[question.outcome]}
              </span>
              {question.outcome !== 'right' && <span>{`The answer: ${question.answer}`}</span>}
            </li>
          ))}
        </ol>
      )}
      <div className="quiz-result-actions">
        <button type="button" aria-expanded={open} aria-controls={answers} onClick={() => setOpen(!open)}>
          {open ? 'Hide answers' : 'Review answers'}
        </button>
        {quiz && (
          <button type="button" disabled={!online} onClick={() => void quiz.start(record.scope)}>
            Quiz again
          </button>
        )}
      </div>
    </section>
  );
}
