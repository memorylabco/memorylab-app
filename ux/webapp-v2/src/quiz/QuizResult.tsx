import { outcomeSaid, outcomesSaid, quizLabel, rightCount, sentence, type QuizRecord } from '@memorylab/agent/quiz';
import { useEffect, useId, useState } from 'react';

import { useAi } from '../ai/useAi';
import { timeAgo } from '../timeAgo';
import { useQuiz } from './QuizProvider';
import './QuizResult.css';

function FinishedAgo({ at }: { at: number }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(tick);
  }, []);
  return <span className="quiz-result-time">{timeAgo(at, now)}</span>;
}

function QuizAgain({ onStart }: { onStart: () => void }) {
  const ai = useAi();
  return (
    <button type="button" disabled={ai !== 'on'} onClick={onStart}>
      Quiz again
    </button>
  );
}

/** A finished quiz in its Study AI thread. */
export function QuizResult({ record }: { record: QuizRecord }) {
  const quiz = useQuiz();
  const [open, setOpen] = useState(false);
  const answers = useId();
  return (
    <section className="quiz-result" aria-label={`${record.title} quiz result`}>
      <div className="quiz-result-top">
        <span className="quiz-result-label">{quizLabel(record)}</span>
        {record.finishedAt !== undefined && <FinishedAgo at={record.finishedAt} />}
      </div>
      <span className="quiz-result-score">{`${rightCount(record)} of ${record.questions.length} right`}</span>
      <div
        role="img"
        aria-label={outcomesSaid(record)}
        className="quiz-result-segments"
        style={{ gridTemplateColumns: `repeat(${record.questions.length}, minmax(0, 1fr))` }}
      >
        {record.questions.map((question, i) => (
          <span key={i} data-outcome={question.outcome} />
        ))}
      </div>
      {open && (
        <ol id={answers} className="quiz-result-answers">
          {record.questions.map((question, i) => (
            <li key={i}>
              <span className="quiz-result-question">{question.question}</span>
              <span className="quiz-result-outcome" data-outcome={question.outcome}>
                {outcomeSaid(question)}
              </span>
              {question.outcome !== 'right' && <span>{`The answer: ${sentence(question.answer)}`}</span>}
            </li>
          ))}
        </ol>
      )}
      <div className="quiz-result-actions">
        <button type="button" aria-expanded={open} aria-controls={answers} onClick={() => setOpen(!open)}>
          {open ? 'Hide answers' : 'Review answers'}
        </button>
        {quiz && <QuizAgain onStart={() => void quiz.start(record.scope)} />}
      </div>
    </section>
  );
}
