import { Dialog } from '@base-ui/react/dialog';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';

import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { CloseIcon } from '../components/icons';
import { useOnline } from '../frame/frameData';
import { shortcutKeyLabel } from '../frame/shortcuts';
import { useStorage } from '../storage/StorageProvider';
import { useUnsavedText } from '../update/typedText';
import { markAnswer } from './questions';
import type { OpenQuiz } from './QuizProvider';
import { quizThread } from './saveQuiz';
import { sentence } from './sentence';
import type { MarkPoint, Outcome, QuizMode, QuizQuestion, QuizRecord } from './types';
import './Quiz.css';

type Format = 'choices' | 'typed';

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
};

const MODES: { mode: QuizMode; label: string; hint: string; formats: string }[] = [
  { mode: 'mixed', label: 'Mixed', hint: 'Choices for facts, your own words for why and how', formats: 'Mixed formats' },
  { mode: 'quick', label: 'Quick check', hint: 'All multiple choice', formats: 'Multiple choice' },
  { mode: 'words', label: 'Own words', hint: 'All in your own words', formats: 'Your own words' },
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
  onAskWhy,
  onAgain,
  saveFailed,
  headingRef,
}: {
  questions: QuizQuestion[];
  answers: Answer[];
  online: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onAskWhy: () => void;
  onAgain: () => void;
  saveFailed: boolean;
}) {
  const right = answers.filter((answer) => answer.outcome === 'right').length;
  const gaps = questions.map((_, i) => i).filter((i) => answers[i]?.outcome !== 'right');
  const strong = questions.filter((_, i) => answers[i]?.outcome === 'right').map((question) => question.topic);
  const gapLine =
    gaps.length === 0 ? 'No gaps this time.' : gaps.length === 1 ? 'One gap to work on.' : `${gaps.length} gaps to work on.`;
  return (
    <div className="quiz-summary">
      <div className="quiz-summary-head">
        <h3 ref={headingRef} tabIndex={-1}>{`${right} of ${questions.length} right`}</h3>
        <span>{(strong.length ? `Strong on ${strong.join(' and ')}. ` : '') + gapLine}</span>
      </div>
      {gaps.length > 0 && (
        <section className="quiz-gaps" aria-labelledby="quiz-gaps-label">
          <h4 id="quiz-gaps-label" className="quiz-label">
            Gaps
          </h4>
          {gaps.map((i) => (
            <div key={i} className="quiz-gap">
              <span className="quiz-gap-text">
                <span className="quiz-gap-tag">{questions[i]!.source.title}</span>
                <span className="quiz-gap-question">{questions[i]!.question}</span>
              </span>
              <span className="quiz-gap-from">{`Question ${i + 1}`}</span>
            </div>
          ))}
        </section>
      )}
      {saveFailed && (
        <p role="alert" className="quiz-failed">
          The quiz couldn’t be saved to Study AI.
        </p>
      )}
      <div className="quiz-actions">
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
  const [kept, setKept] = useState(false);
  useUnsavedText(!kept && answers.some((answer) => answer.outcome !== undefined || answer.typed.trim() !== ''));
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
  const [leaving, setLeaving] = useState(false);
  const ending = useRef(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const choicesRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const answerField = useId();
  const questionText = useId();
  const modeLabel = useId();

  useEffect(() => {
    let stopped = false;
    quiz.questions.then(
      (asked) => {
        if (stopped) return;
        latest.current = asked.map(() => ({ choicesShown: false, typed: '', marking: false, markFailed: false }));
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
  });

  const save = () => {
    if (!questions) return;
    const saving = thread.save(record());
    saved.current = saving;
    saving.then(
      () => {
        setSaveFailed(false);
        setKept(true);
      },
      () => setSaveFailed(true),
    );
  };

  const heading = `${quiz.material.title} · ${quiz.material.from}`;
  const question = questions?.[index];
  const answer = answers[index];
  const asking = !summary && answer !== undefined && answer.outcome === undefined;
  const marked = !summary && answer?.outcome !== undefined;
  const format = question && answer ? formatOf(question, mode, answer) : 'choices';
  const off = !online;

  // On what the keyboard does next. The choices take it as a group, so Enter alone chooses none of them.
  const keyboardPlace = () => {
    const place = summary
      ? resultsRef.current
      : marked
        ? nextRef.current
        : asking
          ? (format === 'typed' ? fieldRef : choicesRef).current
          : retryRef.current;
    return place && !place.matches(':disabled') ? place : popupRef.current;
  };

  // It moves before the dialog sees that what had the focus is gone, or the dialog would take it.
  useLayoutEffect(() => {
    if (!leaving) keyboardPlace()?.focus();
  }, [questions, failed, index, format, summary, answer?.outcome, answer?.choicesShown, answer?.marking, off, leaving]);

  const given = summary && !saveFailed ? 0 : answers.filter((each) => each.outcome || each.typed.trim()).length;
  const leave = () => (given > 0 ? setLeaving(true) : onClose());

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
    setSummary(true);
    save();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Held down, Enter would press the next button the keyboard is put on too.
    if (event.key === 'Enter' && event.repeat && !(event.target instanceof HTMLTextAreaElement)) return event.preventDefault();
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
    <Dialog.Root open onOpenChange={(open) => !open && leave()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="quiz-backdrop" />
        <Dialog.Viewport className="quiz-viewport">
          <Dialog.Popup ref={popupRef} initialFocus={popupRef} className="quiz" onKeyDown={onKeyDown}>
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
                  <button ref={retryRef} type="button" className="quiz-button quiz-primary" disabled={off} onClick={onRetry}>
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
                    <span>{done === 0 ? MODES.find((choice) => choice.mode === mode)!.formats : `${right} right · ${done - right} to work on`}</span>
                  </div>
                  <Segments questions={questions} answers={answers} index={index} asking={asking} />
                </div>

                {summary ? (
                  <Summary
                    questions={questions}
                    answers={answers}
                    online={online}
                    saveFailed={saveFailed}
                    headingRef={resultsRef}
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
                      <p id={questionText} className="quiz-question-text" data-marked={marked || undefined}>
                        {question.question}
                      </p>
                    </div>

                    {format === 'choices' && (
                      <div
                        ref={choicesRef}
                        tabIndex={-1}
                        role="radiogroup"
                        aria-label="Choices"
                        aria-describedby={questionText}
                        className="quiz-options"
                      >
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
                                {state === 'wrong' && option.why && <span className="quiz-option-why">{sentence(option.why)}</span>}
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
                          ref={fieldRef}
                          id={answerField}
                          aria-describedby={questionText}
                          rows={3}
                          value={answer.typed}
                          disabled={off}
                          readOnly={answer.marking}
                          onChange={(event) => change(index, { typed: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                              event.preventDefault();
                              if (!event.repeat) check();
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
                                <strong>{point.lead}</strong> {sentence(point.text)}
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
                          {format === 'choices' ? `Press 1–${question.options.length} to choose` : `${shortcutKeyLabel()} ↵ to check`}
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
                        <button ref={nextRef} type="button" className="quiz-button quiz-primary" onClick={next}>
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
      <AlertDialog
        open={leaving}
        onOpenChange={setLeaving}
        // It would give the focus to the first choice, not to the choices as a group.
        finalFocus={() => ending.current}
        title="End this quiz?"
        description={given === 1 ? 'Your answer won’t be saved.' : `Your ${given} answers won’t be saved.`}
        actions={
          <>
            <AlertDialogClose>Keep going</AlertDialogClose>
            <Button
              variant="danger"
              size="lg"
              onClick={() => {
                ending.current = true;
                onClose();
              }}
            >
              End quiz
            </Button>
          </>
        }
      />
    </Dialog.Root>
  );
}
