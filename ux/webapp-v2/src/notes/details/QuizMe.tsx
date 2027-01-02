import type { QuizScope } from '@memorylab/agent/quiz';
import { useId } from 'react';

import { useAi } from '../../ai/useAi';
import { useQuiz } from '../../quiz/QuizProvider';

const offlineReason = 'Quiz me needs a connection.';

/** Quiz me on the scope, off without one, saying so while offline, and not there with AI off. */
export function QuizMe({ scope, className = 'note-quiz' }: { scope?: QuizScope; className?: string }) {
  const ai = useAi();
  const online = ai === 'on';
  const quiz = useQuiz();
  const reason = useId();
  if (ai === 'off') return null;
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={!online || !quiz || !scope}
        onClick={() => scope && void quiz?.start(scope)}
        title={online ? undefined : offlineReason}
        aria-describedby={online ? undefined : reason}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 5h16v11H10l-5 4v-4H4z" />
          <path d="M10 9.5a2 2 0 1 1 2.5 1.9c-.4.1-.5.4-.5.8v.3M12 14.5h.01" />
        </svg>
        Quiz me
      </button>
      {!online && (
        <span id={reason} className="ml-visually-hidden">
          {offlineReason}
        </span>
      )}
    </>
  );
}
