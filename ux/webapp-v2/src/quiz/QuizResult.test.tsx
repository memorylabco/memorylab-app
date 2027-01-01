import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { QuizResult } from './QuizResult';

afterEach(() => {
  vi.useRealTimers();
});

describe('a quiz result', () => {
  const finished = (finishedAt?: number) => ({
    id: 'quiz-1',
    title: 'Cell Biology',
    scope: { kind: 'deck' as const, deckId: 'cells' },
    mode: 'mixed' as const,
    questions: [{ question: 'Where does the Krebs cycle run?', source: 'Krebs cycle', outcome: 'right' as const, answer: 'In the matrix.' }],
    ...(finishedAt ? { finishedAt } : {}),
  });

  it('says how long ago the quiz finished, and keeps that right while it is open', () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T09:02:30') });
    render(<QuizResult record={finished(new Date('2026-12-01T09:00:00').getTime())} />);
    expect(screen.getByText('2 min ago')).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(60_000));

    expect(screen.getByText('3 min ago')).toBeInTheDocument();
  });

  it('says no time for a quiz saved without one, by an earlier version', () => {
    render(<QuizResult record={finished()} />);

    expect(screen.getByText('1 of 1 right')).toBeInTheDocument();
    expect(screen.queryByText(/ago|just now/i)).not.toBeInTheDocument();
  });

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

  it('starts each outcome and answer with a capital when its answers are reviewed', async () => {
    const question = (outcome: 'right' | 'partly' | 'missed' | 'skipped', response?: string) => ({
      question: 'Where does the Krebs cycle run?',
      source: 'Krebs cycle',
      outcome,
      answer: 'in the matrix.',
      ...(response ? { response } : {}),
    });
    const record = {
      id: 'quiz-1',
      title: 'Cell Biology',
      scope: { kind: 'deck' as const, deckId: 'cells' },
      mode: 'mixed' as const,
      questions: [question('missed', 'to package proteins'), question('skipped'), question('right', 'the matrix')],
    };
    render(<QuizResult record={record} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Review answers' }));

    const [missed, skipped, right] = screen.getAllByRole('listitem');
    expect(within(missed!).getByText('Missed: “to package proteins”')).toBeInTheDocument();
    expect(within(missed!).getByText('The answer: In the matrix.')).toBeInTheDocument();
    expect(within(skipped!).getByText('Skipped')).toBeInTheDocument();
    expect(within(right!).getByText('Right: “the matrix”')).toBeInTheDocument();
  });
});
