import type { InterruptPayload, Message } from '@memorylab/agent';
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { CheckIcon, ChevronDownIcon, CloseIcon, PlusIcon } from '../components/icons';
import { Menu, MenuItem } from '../components/Menu';
import type { Place } from '../frame/place';
import { QuizResult } from '../quiz/QuizResult';
import { useQuiz } from '../quiz/QuizProvider';
import { useQuery } from '../storage/StorageProvider';
import { Answer } from './AnswerActions';
import { Reply } from './Reply';
import { useScreenContext, type ScreenContext } from './screenContext';
import type { ThreadOutline } from './threads';
import { ProposedChanges, ReviewedChanges } from './ChangesCard';
import { useMainSelection } from './useMainSelection';
import { selectedIn, useStudyAi, type Explaining, type Level, type StudyAi, type Unanswered } from './useStudyAi';
import './StudyAi.css';

// Less than the gap between messages, so none of the one before shows.
const ABOVE_QUESTION = 12;

const LEVELS: Level[] = ['Simpler', 'Standard', 'Deeper'];

function ChatIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5h16v11H10l-5 4v-4H4z" />
    </svg>
  );
}

function NoteIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
}

function NoConnectionIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z" />
      <path d="M3 3l18 18" />
    </svg>
  );
}

function day(time: number) {
  const date = new Date(time);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function ContextChip({ context }: { context: ScreenContext }) {
  return (
    <div className="study-ai-context">
      <NoteIcon />
      <span>
        Reading <strong>{context.title}</strong>
        {context.linked > 0 && ` and ${context.linked} linked note${context.linked === 1 ? '' : 's'}`}
      </span>
    </div>
  );
}

// The nth answer of a thread is one element from its first word, so what is scrolled or focused in it stays so.
const answerKey = (n: number) => `answer-${n}`;

type Answering = { ai: StudyAi; online: boolean; title: string; onQuiz?: (explaining: Explaining) => void };

function Bubble({
  message,
  explanation = false,
  settles = false,
  writing = false,
  answering,
}: {
  message: Message;
  explanation?: boolean;
  /** The reply to changes just applied or cancelled. */
  settles?: boolean;
  writing?: boolean;
  answering: Answering;
}) {
  const { ai, online, title, onQuiz } = answering;
  switch (message.role) {
    case 'user':
      return <div className="study-ai-user">{message.content}</div>;
    case 'assistant': {
      const explaining = explanation ? ai.explaining : null;
      return (
        <Answer
          message={message}
          ai={ai}
          title={title}
          online={online}
          writing={writing}
          settles={settles}
          explaining={explaining ? { quote: explaining.quote, onQuiz: onQuiz && (() => onQuiz(explaining)) } : undefined}
        />
      );
    }
    case 'clarification-result':
      return (
        <p className="study-ai-note">
          {message.question} <strong>{message.answer}</strong>
        </p>
      );
    case 'quiz-result': {
      const right = message.userAnswer.trim().toLowerCase() === message.correctAnswer.trim().toLowerCase();
      return (
        <p className="study-ai-note">
          {message.question.question} You answered <strong>{message.userAnswer}</strong>
          {right ? ', which is right.' : <>. The answer is <strong>{message.correctAnswer}</strong>.</>}
        </p>
      );
    }
    case 'quiz-summary':
      return <QuizResult record={message.record} />;
    case 'operation-result':
      // The conversation shows a turn's results together, as one card.
      return null;
  }
}

type Result = Extract<Message, { role: 'operation-result' }>;

/** The history, with each turn's reviewed changes gathered into one entry that ends at `last`, the index of its last message. */
function entries(history: Message[]) {
  const shown: ({ message: Message; last: number } | { results: Result[]; last: number })[] = [];
  history.forEach((message, index) => {
    const previous = shown.at(-1);
    if (message.role !== 'operation-result') shown.push({ message, last: index });
    else if (previous && 'results' in previous && previous.last === index - 1 && message.index > 0) {
      previous.results.push(message);
      previous.last = index;
    } else shown.push({ results: [message], last: index });
  });
  return shown;
}

const answersIn = (history: Message[]) => history.filter((message) => message.role === 'assistant').length;

function Steps({ working }: { working: NonNullable<StudyAi['working']> }) {
  return (
    <div role="status" aria-live="polite" className="study-ai-steps">
      {working.steps.map((step, i) => (
        <span key={i} className="study-ai-step">
          <span className="study-ai-step-done">
            <CheckIcon size={11} />
          </span>
          {step}
        </span>
      ))}
      <span className="study-ai-step" data-current="">
        <span className="study-ai-spinner" aria-hidden="true" />
        {working.current}
      </span>
    </div>
  );
}

function Question({ question, onAnswer, disabled }: { question: InterruptPayload; onAnswer: (value: unknown) => void; disabled: boolean }) {
  const [text, setText] = useState('');
  const field = useId();
  if (question.type === 'operation-review') return <ProposedChanges review={question} disabled={disabled} onAnswer={onAnswer} />;
  if (question.type === 'quiz-question') {
    return (
      <div className="study-ai-question">
        <p>{question.value.question.question}</p>
        <div className="study-ai-choices">
          {question.value.question.choices.map((choice) => (
            <Button key={choice} size="sm" disabled={disabled} onClick={() => onAnswer(choice)}>
              {choice}
            </Button>
          ))}
        </div>
      </div>
    );
  }
  if (question.type !== 'clarification') return null;
  return (
    <form
      className="study-ai-question"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) onAnswer(question.value.map(() => text.trim()));
      }}
    >
      {question.value.map((asked, i) => (
        <p key={i}>{asked.question}</p>
      ))}
      <label htmlFor={field} className="ml-visually-hidden">
        Your answer
      </label>
      <input id={field} className="study-ai-answer" value={text} disabled={disabled} onChange={(event) => setText(event.target.value)} />
      <Button type="submit" size="sm" variant="primary" disabled={disabled || !text.trim()}>
        Answer
      </Button>
    </form>
  );
}

function NoAnswer({ unanswered, online }: { unanswered: Unanswered; online: boolean }) {
  return (
    <>
      {unanswered.text && <div className="study-ai-user">{unanswered.text}</div>}
      {online && (
        <div role="alert" className="study-ai-unanswered">
          <p className="study-ai-failed">
            {unanswered.saving
              ? 'Study AI was cut off as it saved your changes. Check your notes before you ask again.'
              : 'Study AI couldn’t answer.'}
          </p>
          {unanswered.again && (
            <Button size="sm" onClick={unanswered.again}>
              Try again
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function Conversation({ answering }: { answering: Answering }) {
  const { ai, online } = answering;
  const keptAfter = (count: number) => ai.kept.filter((entry) => entry.after === count);
  // While a selection is explained, its latest explanation is the thread's last answer that isn't a reply to changes.
  const settles = (at: number) => ai.history[at - 1]?.role === 'operation-result';
  const explanationAt = ai.explaining ? ai.history.findLastIndex((message, at) => message.role === 'assistant' && !settles(at)) : -1;
  return (
    <div role="log" aria-label="Conversation" className="study-ai-log">
      {keptAfter(0).map((entry, i) => (
        <Reply key={`k0-${i}`} markdown={entry.text} />
      ))}
      {[
        ...entries(ai.history).map((entry) => {
          const batch = 'results' in entry ? entry.results.find((result) => result.batch)?.batch : undefined;
          const answer = 'message' in entry && entry.message.role === 'assistant';
          return (
            <Fragment key={answer ? answerKey(answersIn(ai.history.slice(0, entry.last))) : entry.last}>
              {'results' in entry ? (
                <ReviewedChanges results={entry.results} undo={ai.undoState(batch)} onUndo={() => batch && void ai.undo(batch)} />
              ) : (
                <Bubble
                  message={entry.message}
                  explanation={entry.last === explanationAt}
                  settles={settles(entry.last)}
                  answering={answering}
                />
              )}
              {keptAfter(entry.last + 1).map((kept, i) => (
                <Reply key={`k${entry.last}-${i}`} markdown={kept.text} />
              ))}
            </Fragment>
          );
        }),
        ai.sentText !== null && ai.history.at(-1)?.content !== ai.sentText && (
          <div key="sent" className="study-ai-user">
            {ai.sentText}
          </div>
        ),
        ai.working?.before.trim() && <Reply key="before" markdown={ai.working.before} />,
        ai.working && <Steps key="steps" working={ai.working} />,
        ai.working?.text && (
          <Fragment key={answerKey(answersIn(ai.history))}>
            <Bubble message={{ role: 'assistant', content: ai.working.text }} writing answering={answering} />
          </Fragment>
        ),
      ]}
      {ai.unanswered && !ai.busy && <NoAnswer unanswered={ai.unanswered} online={online} />}
    </div>
  );
}

function Explaining({ ai, online }: { ai: StudyAi; online: boolean }) {
  const { explaining } = ai;
  if (!explaining) return null;
  return (
    <>
      <figure className="study-ai-quote">
        <figcaption>
          <NoteIcon size={13} />
          Selected in {explaining.source}
        </figcaption>
        <blockquote>“{explaining.quote}”</blockquote>
      </figure>
      <div role="radiogroup" aria-label="Explanation level" className="study-ai-levels">
        {LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={explaining.level === level}
            disabled={ai.busy || !online}
            onClick={() => level !== explaining.level && ai.changeLevel(level)}
          >
            {level}
          </button>
        ))}
      </div>
    </>
  );
}

function ThreadList({ threads, onOpen }: { threads: ThreadOutline[]; onOpen: (id: string) => void }) {
  if (!threads.length) return null;
  return (
    <section className="study-ai-offline-section study-ai-earlier">
      <h3 className="study-ai-label">Earlier threads</h3>
      {threads.map((thread) => (
        <button key={thread.id} type="button" className="study-ai-thread" onClick={() => onOpen(thread.id)}>
          <span>{thread.name}</span>
          <span className="study-ai-thread-day">{day(thread.updatedAt)}</span>
        </button>
      ))}
      <span className="study-ai-hint">You can read past threads offline.</span>
    </section>
  );
}

function Offline({ threads, onOpen }: { threads: ThreadOutline[]; onOpen: (id: string) => void }) {
  return (
    <div className="study-ai-offline">
      <div className="study-ai-offline-hero">
        <span className="study-ai-offline-icon">
          <NoConnectionIcon />
        </span>
        <h2>Study AI needs a connection</h2>
        <p>It comes back on its own when you’re online. Nothing you do offline is lost.</p>
      </div>
      <section className="study-ai-offline-section">
        <h3 className="study-ai-label">Still works offline</h3>
        <ul className="study-ai-works">
          <li>Writing and editing notes</li>
          <li>Flashcards and cloze cards you write yourself</li>
          <li>Revising the notes due today</li>
        </ul>
      </section>
      <section className="study-ai-offline-section">
        <h3 className="study-ai-label">Paused until you’re back</h3>
        <p className="study-ai-paused">
          Chat and quizzes, AI card drafts, and deck, tag and link suggestions. Notes you write offline don’t get
          suggestions later; ask for them here once you’re online.
        </p>
      </section>
      <ThreadList threads={threads} onOpen={onOpen} />
    </div>
  );
}

function Composer({ ai, online, placeholder, boxRef }: { ai: StudyAi; online: boolean; placeholder: string; boxRef: RefObject<HTMLTextAreaElement | null> }) {
  const field = useId();
  const off = !online || ai.loadFailed;
  const submit = () => {
    const box = boxRef.current;
    if (!box || off || ai.busy || !box.value.trim()) return;
    if (ai.send(box.value)) box.value = '';
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };
  let footer: ReactNode = 'Uses your notes and general knowledge, so check what matters.';
  if (ai.busy) footer = 'Stop keeps what’s written so far.';
  return (
    <div className="study-ai-composer">
      <div className="study-ai-field" data-off={!online || undefined}>
        <label htmlFor={field} className="ml-visually-hidden">
          Ask Study AI
        </label>
        {/* It keeps its own text: a render as Study AI loads, given the text before a key, would wipe that key in Safari. */}
        <textarea
          ref={boxRef}
          id={field}
          rows={2}
          disabled={off}
          placeholder={!online ? 'Study AI is offline' : placeholder}
          onKeyDown={onKeyDown}
        />
        {ai.busy ? (
          <Button variant="primary" iconOnly aria-label="Stop" onClick={ai.stop}>
            <StopIcon />
          </Button>
        ) : (
          <Button variant="accent" iconOnly aria-label="Send" disabled={off} onClick={submit}>
            <SendIcon />
          </Button>
        )}
      </div>
      {online && <span className="study-ai-hint">{footer}</span>}
    </div>
  );
}

/** The Study AI panel beside the screen, which reads what the screen shows. */
export function StudyAiPanel({
  place,
  online,
  thread,
  question,
  onClose,
}: {
  place: Place;
  online: boolean;
  /** A thread to open, a new object each time it should open. */
  thread?: { id: string } | null;
  /** A question to ask in a new thread, a new object each time it should be asked. */
  question?: { text: string } | null;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const ai = useStudyAi({ place, online, thread, question });
  const quiz = useQuiz();
  const context = useScreenContext(userId, place);
  const selection = useMainSelection(JSON.stringify(place));
  const threads = useQuery('studyAiThreads', userId).data ?? [];
  const current = threads.find((thread) => thread.id === ai.threadId);
  const title = current?.name ?? (ai.threadId ? 'New thread' : online ? 'New thread' : 'Study AI');
  const showOffline = !online && !ai.threadId;

  const box = useRef<HTMLTextAreaElement>(null);
  // Opening the panel, or one of its threads from elsewhere, puts the cursor in its box, unless the user is typing by then.
  useEffect(() => {
    const focus = () => {
      const active = document.activeElement;
      if (active && active !== document.body && active.matches('input, textarea, [contenteditable="true"]')) return;
      box.current?.focus();
    };
    focus();
    // A dialog it was opened from gives the focus back as it closes.
    const later = setTimeout(focus);
    return () => clearTimeout(later);
  }, [thread, question]);

  // The conversation follows what is added to it while the reader is at its end, and from every new message.
  const body = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const onScroll = () => {
    const element = body.current!;
    following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
  };
  useEffect(() => {
    if (ai.busy) following.current = true;
  }, [ai.busy]);
  useLayoutEffect(() => {
    if (showOffline && body.current) body.current.scrollTop = 0;
  }, [showOffline]);
  const asked = useRef<HTMLDivElement>(null);
  const placed = useRef<InterruptPayload | null>(null);
  useLayoutEffect(() => {
    const element = body.current;
    if (!element || showOffline) return;
    if (!ai.question || !asked.current) {
      placed.current = null;
      if (following.current) element.scrollTop = element.scrollHeight;
      return;
    }
    // A question longer than the panel opens at its start, and stays put as the user reads down it.
    if (placed.current === ai.question) return;
    // The run's steps above it go as the run ends, which moves it.
    if (!ai.busy) placed.current = ai.question;
    element.scrollTop += asked.current.getBoundingClientRect().top - element.getBoundingClientRect().top - ABOVE_QUESTION;
  });

  return (
    <aside aria-label="Study AI" className="study-ai">
      <div className="study-ai-header">
        <span className="study-ai-mark">
          <ChatIcon />
        </span>
        {showOffline ? (
          <span className="study-ai-title">{title}</span>
        ) : (
          <Menu
            align="start"
            trigger={
              <button type="button" className="study-ai-title study-ai-title-button">
                <span>{title}</span>
                <ChevronDownIcon size={14} />
              </button>
            }
          >
            {threads.map((thread) => (
              <MenuItem key={thread.id} onClick={() => void ai.openThread(thread.id)}>
                <span className="study-ai-menu-thread">
                  <span>{thread.name}</span>
                  <span className="study-ai-thread-day">{day(thread.updatedAt)}</span>
                </span>
              </MenuItem>
            ))}
            {threads.length === 0 && <MenuItem disabled>No earlier threads</MenuItem>}
          </Menu>
        )}
        {!online && <span className="study-ai-badge">Offline</span>}
        {online && (
          <Button
            iconOnly
            aria-label="Start a new thread"
            onClick={() => {
              ai.newThread();
              box.current?.focus();
            }}
          >
            <PlusIcon size={16} strokeWidth="2.4" />
          </Button>
        )}
        <Button variant="ghost" iconOnly aria-label="Close Study AI" onClick={onClose}>
          <CloseIcon size={16} />
        </Button>
      </div>

      <div ref={body} className="study-ai-body" onScroll={onScroll}>
        {showOffline ? (
          <Offline threads={threads} onOpen={(id) => void ai.openThread(id)} />
        ) : (
          <>
            {online && context && !ai.explaining && <ContextChip context={context} />}
            <Explaining ai={ai} online={online} />
            <Conversation
              answering={{
                ai,
                online,
                title,
                onQuiz: quiz
                  ? ({ quote, sourceId }) => void quiz.start({ kind: 'selection', text: quote, ...(sourceId ? { sourceId } : {}) })
                  : undefined,
              }}
            />
            {ai.question && (
              <div ref={asked} className="study-ai-asked">
                <Question question={ai.question} disabled={ai.busy || !online} onAnswer={(value) => ai.answer(value)} />
              </div>
            )}
            {!online && (
              <div className="study-ai-offline-note">
                <h2>Study AI needs a connection</h2>
                <p>It comes back on its own when you’re online.</p>
              </div>
            )}
            {ai.loadFailed && (
              <p role="alert" className="study-ai-failed">
                Study AI couldn’t load. Check your connection and open it again.
              </p>
            )}
          </>
        )}
      </div>

      {online && selection && ai.ready && !ai.busy && (
        <div className="study-ai-selection">
          <Button size="sm" onClick={() => ai.explain(selection)}>
            Explain the selection
          </Button>
          {quiz && (
            <Button size="sm" onClick={() => void quiz.start({ kind: 'selection', text: selection, ...selectedIn(place) })}>
              Quiz me on the selection
            </Button>
          )}
        </div>
      )}
      <Composer ai={ai} online={online} placeholder={ai.explaining ? 'Ask a follow-up' : 'Ask about your notes, or ask for a quiz'} boxRef={box} />
    </aside>
  );
}
