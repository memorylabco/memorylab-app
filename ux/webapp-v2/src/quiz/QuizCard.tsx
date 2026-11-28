import { Dialog } from '@base-ui/react/dialog';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { CloseIcon } from '../components/icons';
import { useOnline } from '../frame/frameData';
import { useStorage } from '../storage/StorageProvider';
import { markAnswer } from './questions';
import type { OpenQuiz } from './QuizProvider';
import { quizThread } from './saveQuiz';
import type { MarkPoint, Outcome, QuizMode, QuizQuestion, QuizRecord } from './types';
import './Quiz.css';

type Format = 'choices' | 'typed';

type CardState = 'none' | 'adding' | 'added' | 'has' | 'gone' | 'failed';

type Answer = {
  choicesShown: boolean;
  typed: string;
  picked?: number;
  /** How the question was answered, kept when the switch changes after. */
  as?: Format;
  outcome?: Outcome;
  points?: MarkPoint[];
  marking: boolean;
  markFailed: boolean;
  card: CardState;
};

const MODES: { mode: QuizMode; label: string; hint: string }[] = [
  { mode: 'mixed', label: 'Mixed', hint: 'Choices for facts, your own words for why and how' },
  { mode: 'quick', label: 'Quick check', hint: 'All multiple choice' },
  { mode: 'words', label: 'Own words', hint: 'All in your own words' },
];

const LEADS: Record<MarkPoint['kind'], string> = { got: 'Got it:', missed: 'Missed:', wrong: 'Not quite:', so: 'So:' };

function formatOf(question: QuizQuestion, mode: QuizMode, answer: Answer): Format {
  if (answer.as) return answer.as;
  if (answer.choicesShown || mode === 'quick') return 'choices';
  if (mode === 'words') return 'typed';
  return question.kind === 'fact' ? 'choices' : 'typed';
}

function verdict(answer: Answer) {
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

/** Why a gap's card can't be added to its note, if it can't. */
const cardNote = (card: CardState, title: string) =>
  card === 'has' ? `${title} has a flashcard` : card === 'gone' ? `${title} was deleted` : undefined;

type Point = { kind: 'got' | 'missed' | 'wrong' | 'so' | 'info'; lead: string; text: string };

function pointsOf(question: QuizQuestion, answer: Answer): Point[] {
  const theAnswer: Point = { kind: 'info', lead: 'The answer:', text: question.explanation };
  if (answer.outcome === 'skipped') return [theAnswer];
  if (answer.outcome === 'right' || (answer.as === 'choices' && answer.outcome === 'partly')) {
    return [{ kind: 'got', lead: 'Right:', text: question.explanation }];
  }
  if (answer.as === 'choices' || !answer.points?.length) return [theAnswer];
  return answer.points.map((point) => ({ kind: point.kind, lead: LEADS[point.kind], text: point.text }));
}

const ICONS: Record<Point['kind'], string> = { got: '✓', missed: '!', wrong: '✕', so: '→', info: '→' };

function Segments({
  questions,
  answers,
  index,
  asking,
}: {
  questions: QuizQuestion[];
  answers: Answer[];
  index: number;
  asking: boolean;
}) {
  const done = answers.filter((answer) => answer.outcome);
  const label = `Question ${Math.min(index + 1, questions.length)} of ${questions.length}. ${done.filter((a) => a.outcome === 'right').length} right so far.`;
  return (
    <div
      role="img"
      aria-label={label}
      className="quiz-segments"
      style={{ gridTemplateColumns: `repeat(${questions.length}, minmax(0, 1fr))` }}
    >
      {questions.map((_, i) => (
        <span
          key={i}
          className="quiz-segment"
          data-outcome={answers[i]?.outcome ?? (i === index && asking ? 'current' : undefined)}
        />
      ))}
    </div>
  );
}

function Summary({
  questions,
  answers,
  online,
  onAddAll,
  onAskWhy,
  onAgain,
  saveFailed,
}: {
  questions: QuizQuestion[];
  answers: Answer[];
  online: boolean;
  onAddAll: () => void;
  onAskWhy: () => void;
  onAgain: () => void;
  saveFailed: boolean;
}) {
  const right = answers.filter((answer) => answer.outcome === 'right').length;
  const gaps = questions.map((_, i) => i).filter((i) => answers[i]?.outcome !== 'right');
  const pending = gaps.filter((i) => answers[i]!.card === 'none' || answers[i]!.card === 'failed');
  const strong = questions.filter((_, i) => answers[i]?.outcome === 'right').map((question) => question.topic);
  const gapLine =
    gaps.length === 0 ? 'No gaps this time.' : gaps.length === 1 ? 'One gap to work on.' : `${gaps.length} gaps to work on.`;
  return (
    <div className="quiz-summary">
      <div className="quiz-summary-head">
        <h3>{`${right} of ${questions.length} right`}</h3>
        <span>{(strong.length ? `Strong on ${strong.join(' and ')}. ` : '') + gapLine}</span>
      </div>
      {gaps.length > 0 && (
        <section className="quiz-gaps" aria-labelledby="quiz-gaps-label">
          <h4 id="quiz-gaps-label" className="quiz-label">
            Gaps, as flashcard drafts
          </h4>
          {gaps.map((i) => {
            const { card } = answers[i]!;
            const source = questions[i]!.source;
            const tag =
              card === 'added'
                ? 'Added to your notes'
                : card === 'failed'
                  ? 'Couldn’t add this card. Try again.'
                  : (cardNote(card, source.title) ?? 'Flashcard draft');
            return (
              <div key={i} className="quiz-gap" data-added={card === 'added' || undefined}>
                <span className="quiz-gap-text">
                  <span className="quiz-gap-tag">{tag}</span>
                  <span className="quiz-gap-card">{questions[i]!.card.front}</span>
                </span>
                <span className="quiz-gap-from">{`Question ${i + 1}`}</span>
              </div>
            );
          })}
        </section>
      )}
      {saveFailed && (
        <p role="alert" className="quiz-failed">
          The quiz couldn’t be saved to Study AI.
        </p>
      )}
      <div className="quiz-actions">
        {pending.length > 0 && (
          <button type="button" className="quiz-button quiz-accent" onClick={onAddAll}>
            {pending.length === 1 ? 'Add the card' : `Add ${pending.length} cards`}
          </button>
        )}
        <button type="button" className="quiz-button quiz-outline" disabled={saveFailed} onClick={onAskWhy}>
          Ask why in Study AI
        </button>
        <span className="quiz-gap-fill" />
        <button type="button" className="quiz-button quiz-ghost" disabled={!online} onClick={onAgain}>
          Play again
        </button>
        <Dialog.Close className="quiz-button quiz-primary">Done</Dialog.Close>
      </div>
    </div>
  );
}

/** What a quiz shows when it can't start: on nothing to ask about, or on notes that couldn't be read. */
export function NoQuiz({ failed, onClose, onAgain }: { failed: boolean; onClose: () => void; onAgain: () => void }) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="quiz-backdrop" />
        <Dialog.Viewport className="quiz-viewport">
          <Dialog.Popup className="quiz quiz-none">
            <Dialog.Title className="quiz-none-title">{failed ? 'The quiz couldn’t open' : 'Nothing to quiz on'}</Dialog.Title>
            <Dialog.Description className="quiz-none-text">
              {failed
                ? 'Your notes couldn’t be read. Try again in a moment.'
                : 'There’s nothing here to quiz you on yet. Write some notes, then try again.'}
            </Dialog.Description>
            <div className="quiz-actions">
              <span className="quiz-gap-fill" />
              {failed && (
                <button type="button" className="quiz-button quiz-outline" onClick={onAgain}>
                  Try again
                </button>
              )}
              <Dialog.Close className="quiz-button quiz-primary">Close</Dialog.Close>
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Props = {
  quiz: OpenQuiz;
  userId: string;
  idToken(forceRefresh?: boolean): Promise<string>;
  onClose: () => void;
  /** Starts a new quiz on the same scope, saved in a thread of its own. */
  onAgain: () => void;
  /** Starts this quiz again after its questions couldn't be written, saved where this one would have been. */
  onRetry: () => void;
  onAskWhy: (threadId: string) => void;
};

/** A quiz in a focused card over the page. Its result is kept only in a Study AI thread. */
export function QuizCard({ quiz, userId, idToken, onClose, onAgain, onRetry, onAskWhy }: Props) {
  const storage = useStorage();
  const online = useOnline();
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<QuizMode>('mixed');
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [summary, setSummary] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [thread] = useState(() =>
    quizThread({
      storage,
      userId,
      idToken,
      ...(quiz.threadId ? { threadId: quiz.threadId } : {}),
      ...(quiz.after ? { after: quiz.after } : {}),
    }),
  );
  const [recordId] = useState(() => crypto.randomUUID());
  const latest = useRef<Answer[]>([]);
  const saved = useRef<Promise<string> | null>(null);
  const summarised = useRef(false);
  const answerField = useId();
  const modeLabel = useId();

  useEffect(() => {
    let stopped = false;
    quiz.questions.then(
      (asked) => {
        if (stopped) return;
        latest.current = asked.map((question) => ({
          choicesShown: false,
          typed: '',
          marking: false,
          markFailed: false,
          card: question.source.kind === 'note' && question.source.hasFlashcard ? 'has' : 'none',
        }));
        setAnswers(latest.current);
        setQuestions(asked);
      },
      () => {
        if (!stopped) setFailed(true);
      },
    );
    return () => {
      stopped = true;
    };
  }, [quiz.questions]);

  const change = (i: number, patch: Partial<Answer>) => {
    latest.current = latest.current.map((answer, j) => (j === i ? { ...answer, ...patch } : answer));
    setAnswers(latest.current);
  };

  const record = (): QuizRecord => ({
    id: recordId,
    title: quiz.material.title,
    scope: quiz.scope,
    mode,
    questions: questions!.map((question, i) => {
      const answer = latest.current[i]!;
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
      };
    }),
    cards: latest.current.filter((answer) => answer.card === 'added').length,
  });

  const save = () => {
    if (!summarised.current || !questions) return;
    const saving = thread.save(record());
    saved.current = saving;
    saving.then(
      () => setSaveFailed(false),
      () => setSaveFailed(true),
    );
  };

  const addCard = (i: number) => {
    const question = questions![i]!;
    const answer = latest.current[i]!;
    if (answer.card !== 'none' && answer.card !== 'failed') return;
    change(i, { card: 'adding' });
    const gap = {
      sourceId: question.source.id,
      sourceKind: question.source.kind,
      front: question.card.front,
      back: question.card.back,
    };
    storage.write('addQuizCard', userId, gap).then(
      (added) => {
        change(i, { card: added === 'has-card' ? 'has' : added === 'no-note' ? 'gone' : 'added' });
        save();
      },
      () => change(i, { card: 'failed' }),
    );
  };

  const heading = `${quiz.material.title} · ${quiz.material.from}`;
  const question = questions?.[index];
  const answer = answers[index];
  const asking = !summary && answer !== undefined && answer.outcome === undefined;
  const marked = !summary && answer?.outcome !== undefined;
  const format = question && answer ? formatOf(question, mode, answer) : 'choices';
  const off = !online;

  const pick = (i: number) => {
    if (!question || !answer || !asking || off) return;
    const correct = question.options[i]!.correct;
    change(index, { picked: i, as: 'choices', outcome: correct ? (answer.choicesShown ? 'partly' : 'right') : 'missed' });
  };

  const check = () => {
    if (!question || !answer || !asking || off || answer.marking || !answer.typed.trim()) return;
    const at = index;
    change(at, { marking: true, markFailed: false });
    // An answer given another way while this was marked stands.
    const open = () => latest.current[at]?.outcome === undefined;
    markAnswer(quiz.ai, question, answer.typed.trim()).then(
      ({ outcome, points }) => change(at, open() ? { marking: false, as: 'typed', outcome, points } : { marking: false }),
      () => change(at, open() ? { marking: false, markFailed: true } : { marking: false }),
    );
  };

  const next = () => {
    if (!questions) return;
    if (index < questions.length - 1) {
      setIndex(index + 1);
      return;
    }
    summarised.current = true;
    setSummary(true);
    save();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!asking || format !== 'choices' || event.target instanceof HTMLTextAreaElement) return;
    const key = Number(event.key);
    if (Number.isInteger(key) && key >= 1 && key <= (question?.options.length ?? 0)) {
      event.preventDefault();
      pick(key - 1);
    }
  };

  const right = answers.filter((a) => a.outcome === 'right').length;
  const done = answers.filter((a) => a.outcome).length;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="quiz-backdrop" />
        <Dialog.Viewport className="quiz-viewport">
          <Dialog.Popup className="quiz" onKeyDown={onKeyDown}>
            <div className="quiz-header">
              <span className="quiz-badge">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 5h16v11H10l-5 4v-4H4z" />
                </svg>
                Study AI quiz
              </span>
              <Dialog.Title className="quiz-title">{heading}</Dialog.Title>
              <Dialog.Close className="quiz-end">
                <CloseIcon size={14} />
                End quiz
              </Dialog.Close>
            </div>

            {off && (
              <p role="alert" className="quiz-offline">
                The quiz needs a connection. It carries on when you’re back online.
              </p>
            )}

            {!questions && !failed && (
              <p role="status" className="quiz-writing">
                <span className="quiz-spinner" aria-hidden="true" />
                Writing questions from your notes…
              </p>
            )}

            {(failed || questions?.length === 0) && (
              <div className="quiz-empty">
                <p role="alert">Study AI couldn’t write a quiz from these notes. Try again in a moment.</p>
                <div className="quiz-actions">
                  <button type="button" className="quiz-button quiz-primary" disabled={off} onClick={onRetry}>
                    Try again
                  </button>
                </div>
              </div>
            )}

            {questions && questions.length > 0 && question && answer && (
              <>
                {!summary && (
                  <div className="quiz-modes">
                    <span id={modeLabel} className="quiz-mode-label">
                      Questions
                    </span>
                    <div role="radiogroup" aria-labelledby={modeLabel} className="quiz-mode-switch">
                      {MODES.map((choice) => (
                        <button
                          key={choice.mode}
                          type="button"
                          role="radio"
                          aria-checked={mode === choice.mode}
                          onClick={() => setMode(choice.mode)}
                        >
                          {choice.label}
                        </button>
                      ))}
                    </div>
                    <span className="quiz-hint">{MODES.find((choice) => choice.mode === mode)!.hint}</span>
                  </div>
                )}

                <div className="quiz-progress">
                  <div className="quiz-progress-text">
                    <span>{summary ? 'Quiz complete' : `Question ${index + 1} of ${questions.length}`}</span>
                    <span>{done === 0 ? 'Mixed formats' : `${right} right · ${done - right} to work on`}</span>
                  </div>
                  <Segments questions={questions} answers={answers} index={index} asking={asking} />
                </div>

                {summary ? (
                  <Summary
                    questions={questions}
                    answers={answers}
                    online={online}
                    saveFailed={saveFailed}
                    onAddAll={() => questions.forEach((_, i) => latest.current[i]!.outcome !== 'right' && addCard(i))}
                    onAskWhy={() => saved.current?.then(onAskWhy, () => setSaveFailed(true))}
                    onAgain={onAgain}
                  />
                ) : (
                  <div className="quiz-body">
                    <div className="quiz-question">
                      <span className="quiz-format" data-format={format}>
                        {format === 'choices'
                          ? answer.choicesShown
                            ? 'Multiple choice · counts as partly right'
                            : 'Multiple choice'
                          : 'In your own words'}
                      </span>
                      <p className="quiz-question-text" data-marked={marked || undefined}>
                        {question.question}
                      </p>
                    </div>

                    {format === 'choices' && (
                      <div role="radiogroup" aria-label="Choices" className="quiz-options">
                        {question.options.map((option, i) => {
                          const state = marked ? (option.correct ? 'right' : answer.picked === i ? 'wrong' : 'other') : undefined;
                          return (
                            <button
                              key={option.text}
                              type="button"
                              role="radio"
                              aria-checked={answer.picked === i}
                              className="quiz-option"
                              data-state={state}
                              disabled={marked || off}
                              onClick={() => pick(i)}
                            >
                              <span className="quiz-option-badge" aria-hidden="true">
                                {state === 'right' ? '✓' : state === 'wrong' ? '✕' : i + 1}
                              </span>
                              <span className="quiz-option-text">
                                <span className="quiz-option-label">{option.text}</span>
                                {state === 'wrong' && option.why && <span className="quiz-option-why">{option.why}</span>}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {format === 'typed' && asking && (
                      <div className="quiz-typed">
                        <label htmlFor={answerField} className="quiz-mode-label">
                          Your answer
                        </label>
                        <textarea
                          id={answerField}
                          rows={3}
                          value={answer.typed}
                          disabled={off || answer.marking}
                          onChange={(event) => change(index, { typed: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                              event.preventDefault();
                              check();
                            }
                          }}
                        />
                        {answer.markFailed && (
                          <p role="alert" className="quiz-failed">
                            Study AI couldn’t check your answer. Try again.
                          </p>
                        )}
                      </div>
                    )}

                    {marked && answer.as === 'typed' && (
                      <div className="quiz-your-answer">
                        <span className="quiz-label">Your answer</span>
                        <span>{answer.typed}</span>
                      </div>
                    )}
                    {marked && answer.outcome === 'skipped' && (
                      <div className="quiz-your-answer">
                        <span className="quiz-label">You skipped this one</span>
                        <span>No answer given.</span>
                      </div>
                    )}

                    {marked && (
                      <div className="quiz-mark" data-outcome={answer.outcome}>
                        <span className="quiz-verdict">{verdict(answer)}</span>
                        <ul className="quiz-points">
                          {pointsOf(question, answer).map((point, i) => (
                            <li key={i}>
                              <span className="quiz-point-icon" data-kind={point.kind} aria-hidden="true">
                                {ICONS[point.kind]}
                              </span>
                              <span>
                                <strong>{point.lead}</strong> {point.text}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <span className="quiz-source">From {question.source.title}</span>
                      </div>
                    )}

                    <div className="quiz-actions">
                      {asking && (
                        <button
                          type="button"
                          className="quiz-button quiz-outline"
                          disabled={off}
                          onClick={() => change(index, { as: format, outcome: 'skipped' })}
                        >
                          I don’t know
                        </button>
                      )}
                      {asking && format === 'typed' && (
                        <button
                          type="button"
                          className="quiz-button quiz-dashed"
                          disabled={off}
                          onClick={() => change(index, { choicesShown: true })}
                        >
                          Show choices
                        </button>
                      )}
                      {marked && answer.outcome !== 'right' && (
                        <button
                          type="button"
                          className="quiz-button quiz-dashed"
                          data-added={answer.card === 'added' || undefined}
                          disabled={answer.card !== 'none' && answer.card !== 'failed'}
                          onClick={() => addCard(index)}
                        >
                          {answer.card === 'added'
                            ? 'Flashcard added'
                            : (cardNote(answer.card, question.source.title) ??
                              (answer.card === 'failed' ? 'Couldn’t add it. Try again' : 'Make a flashcard for this'))}
                        </button>
                      )}
                      {marked && answer.as === 'typed' && (answer.outcome === 'partly' || answer.outcome === 'missed') && (
                        <button
                          type="button"
                          className="quiz-button quiz-ghost"
                          onClick={() => change(index, { outcome: 'right', points: [] })}
                        >
                          I was right
                        </button>
                      )}
                      <span className="quiz-gap-fill" />
                      {asking && (
                        <span className="quiz-hint">
                          {format === 'choices' ? `Press 1–${question.options.length} to choose` : '⌘ ↵ to check'}
                        </span>
                      )}
                      {asking && format === 'typed' && (
                        <button
                          type="button"
                          className="quiz-button quiz-primary"
                          disabled={off || answer.marking || !answer.typed.trim()}
                          onClick={check}
                        >
                          {answer.marking ? 'Checking…' : 'Check answer'}
                        </button>
                      )}
                      {marked && (
                        <button type="button" className="quiz-button quiz-primary" onClick={next}>
                          {index < questions.length - 1 ? 'Next question' : 'See results'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
