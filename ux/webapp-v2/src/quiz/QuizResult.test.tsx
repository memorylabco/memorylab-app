import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { QuizResult } from './QuizResult';

describe('a quiz result', () => {
  it('counts no flashcards, though an earlier version saved it with some', () => {
    const saved = {
      id: 'quiz-1',
      title: 'Cell Biology',
      scope: { kind: 'deck' as const, deckId: 'cells' },
      mode: 'mixed' as const,
      questions: [
        { question: 'Where does the Krebs cycle run?', source: 'Krebs cycle', outcome: 'missed' as const, answer: 'In the matrix.' },
      ],
      cards: 1,
    };

    render(<QuizResult record={saved} />);

    expect(screen.getByText('0 of 1 right')).toBeInTheDocument();
    expect(screen.queryByText(/flashcard/i)).not.toBeInTheDocument();
  });
});
