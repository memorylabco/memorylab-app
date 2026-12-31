import {
  gapNames,
  isRevising,
  namesTitle,
  ratingGaps,
  relateQuestion,
  reviewStreak,
  type ContentDocument,
  type ExerciseKind,
  type ReviewRating,
  type SavedConnection,
} from '@memorylab/core';
import type { ExerciseCard } from '@memorylab/storage';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { CloseIcon } from '../components/icons';
import { Menu, MenuItem } from '../components/Menu';
import { useToast } from '../components/Toast';
import { useScreenTitle } from '../frame/screenTitle';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { EditPanel } from './EditPanel';
import { Formatted } from './Formatted';
import {
  deckSession,
  givenSession,
  minutesFor,
  notes,
  noteTitle,
  ratingsOffered,
  revisionSettings,
  type RevisionSettings,
} from './revision';
import { useToday } from './useToday';
import './Revision.css';

// A scheduled session revises due notes, and a practice one the given notes, due or not.
type Session = {
  cards: ContentDocument[];
  /** What each note's card asks, by the note's id; the card shows the note as `cards` holds it. */
  asked: Record<string, ExerciseCard>;
  deckTitles: Map<string, string>;
  settings: RevisionSettings;
  scheduled: boolean;
};

const idsIn = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

/**
 * `?decks=<id>,…` revises the notes due in those decks, as the picker starts it. `?notes=<id>,…` revises exactly
 * those notes in that order, due or not, as Home's "Practise these" starts it.
 */
export function RevisionSession() {
  useScreenTitle('Revise');
  const userId = useAuth().user!.id;
  const storage = useStorage();
  const [params] = useSearchParams();
  const given = idsIn(params.get('notes'));
  const decks = idsIn(params.get('decks'));
  const key = JSON.stringify([given, decks]);
  // Null when there's nothing to revise, and 'failed' when the notes couldn't be read.
  const [session, setSession] = useState<Session | null | 'failed'>();

  useEffect(() => {
    let stopped = false;
    const build = async (): Promise<Session | null> => {
      const settings = revisionSettings(await storage.read('settings', userId));
      const [active, archived] = await Promise.all([storage.read('decks', userId), storage.read('archivedDecks', userId)]);
      const deckTitles = new Map(
        [...active, ...archived].map((deck) => [deck.id, typeof deck.title === 'string' ? deck.title : '']),
      );
      let cards: ContentDocument[] = [];
      if (given.length > 0) {
        const found = await Promise.all(given.map((id) => storage.read('getDocument', userId, id)));
        cards = givenSession(found, settings.sessionLimit, new Set(archived.map((deck) => deck.id)));
      } else if (decks.length > 0) {
        const due = await storage.read('notesDueToday', userId, new Date());
        cards = deckSession(due, active, new Set(decks), settings.sessionLimit);
      }
      if (cards.length === 0) return null;
      const asked = await storage.read('cardExercises', userId, cards.map((card) => card.id));
      if (asked.length === 0) return null;
      return {
        cards: asked.map(({ note }) => note),
        asked: Object.fromEntries(asked.map((card) => [card.note.id, card])),
        deckTitles,
        settings,
        scheduled: given.length === 0,
      };
    };
    build().then(
      (built) => !stopped && setSession(built),
      () => !stopped && setSession('failed'),
    );
    return () => {
      stopped = true;
    };
  }, [storage, userId, key]);

  if (session === null) return <Navigate to="/revision" replace state={{ closesTo: '/' }} />;
  if (session === 'failed') return <SessionFailed />;
  if (!session) return null;
  return <SessionRun {...session} />;
}

type Tally = Record<ReviewRating, number>;

function isTyping(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
  );
}

// A toast is a dialog too, but inside a live region, and it takes no keys.
const somethingOpen = () =>
  [...document.querySelectorAll('[role="menu"], [role="dialog"], [role="alertdialog"]')].some(
    (open) => !open.closest('[aria-live]'),
  );

function SessionRun({ cards: initialCards, asked: initialAsked, deckTitles, settings, scheduled }: Session) {
  const userId = useAuth().user!.id;
  const storage = useStorage();
  const navigate = useNavigate();
  const toast = useToast();
  const { today, catchUp } = useToday();
  const [cards, setCards] = useState(initialCards);
  const [asked, setAsked] = useState(initialAsked);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  // The note in the panel, which holds the session on its card, unrated, until Done.
  const [editing, setEditing] = useState<ContentDocument | null>(null);
  const [tally, setTally] = useState<Tally>({ Forgot: 0, Hard: 0, Easy: 0 });
  // A note out of revision stays out when rated, so it doesn't come back.
  const [comingBack, setComingBack] = useState<Tally>({ Forgot: 0, Hard: 0, Easy: 0 });
  const [startedAt] = useState(() => Date.now());
  const busy = useRef(false);
  const cardRef = useRef<HTMLElement>(null);

  const card = cards[index] as ContentDocument | undefined;
  const cardAsks = card ? asked[card.id] : undefined;
  const leftSession = (note: ContentDocument) => note.isArchived === true || (scheduled && !isRevising(note));

  // Another tab or a sync can take the note on screen out of revision.
  const { data: shown } = useQuery('getDocument', userId, card?.id ?? '');
  useEffect(() => {
    if (!card || editing || shown?.id !== card.id || !(scheduled && !isRevising(shown))) return;
    setCards((current) => current.filter((note) => note.id !== card.id));
    setRevealed(false);
  }, [shown]);
  const offered = ratingsOffered(settings);
  const done = !card;

  const reveal = () => {
    setRevealed(true);
    // So Space, pressed again, lands on no rating button.
    cardRef.current?.focus();
  };

  const rate = async (rating: ReviewRating) => {
    if (!card || busy.current) return;
    const time = new Date();
    if (catchUp(time)) return;
    busy.current = true;
    try {
      // Another tab or device may have rated, archived or deleted the note since the session began.
      const current = await storage.read('getDocument', userId, card.id);
      if (!current || leftSession(current)) {
        setCards((shown) => shown.filter((note) => note.id !== card.id));
        setRevealed(false);
        return;
      }
      // The card keeps what it asked, which the person may already have seen answered.
      if (JSON.stringify(current.reviewData ?? null) !== JSON.stringify(card.reviewData ?? null)) {
        setCards((shown) => shown.map((note) => (note.id === card.id ? { ...note, reviewData: current.reviewData } : note)));
        return;
      }
      await storage.write('saveRating', userId, card.id, rating, cardAsks?.exercise ?? { kind: 'recall' }, settings, time);
      setTally((current) => ({ ...current, [rating]: current[rating] + 1 }));
      if (isRevising(card)) setComingBack((current) => ({ ...current, [rating]: current[rating] + 1 }));
      setRevealed(false);
      setIndex((current) => current + 1);
    } catch {
      toast.show({ title: 'Couldn’t save that rating. Try again.' });
    } finally {
      busy.current = false;
    }
  };

  /** Resolves to whether the note was taken out of the session. */
  const takeOut = async (write: (id: string) => Promise<unknown>, said: string, failed: string) => {
    if (!card || busy.current) return false;
    busy.current = true;
    try {
      await write(card.id);
      setCards((current) => current.filter((shown) => shown.id !== card.id));
      setRevealed(false);
      setEditing(null);
      toast.show({ title: said });
      return true;
    } catch {
      toast.show({ title: failed });
      return false;
    } finally {
      busy.current = false;
    }
  };

  const archive = () =>
    takeOut(
      (id) => storage.write('archiveNote', userId, id),
      'Note archived. It won’t come up in revision.',
      'Couldn’t archive the note. Try again.',
    );

  const stopRevising = () =>
    takeOut(
      (id) => storage.write('stopRevising', userId, id),
      'This note won’t come up in revision. It stays in your notes.',
      'Couldn’t stop revising the note. Try again.',
    );

  const remove = () =>
    takeOut((id) => storage.write('deleteDocument', userId, id), 'Note deleted.', 'Couldn’t delete the note. Try again.');

  const edit = () => {
    if (card && !busy.current) setEditing(card);
  };

  // The card shows the note as stored, with the edits and any review saved elsewhere meanwhile, and asks what it now calls for.
  const backToCard = async (id: string) => {
    const [again] = await storage.read('cardExercises', userId, [id]);
    if (!again || leftSession(again.note)) {
      setCards((shown) => shown.filter((note) => note.id !== id));
      setRevealed(false);
    } else {
      setCards((shown) => shown.map((note) => (note.id === id ? again.note : note)));
      setAsked((shown) => ({ ...shown, [id]: again }));
      if (JSON.stringify(again.exercise) !== JSON.stringify(asked[id]?.exercise)) setRevealed(false);
    }
    setEditing(null);
  };

  const wasEditing = useRef(false);
  useEffect(() => {
    // So Space and the rating keys answer the card, not the button that opened the panel.
    if (wasEditing.current && !editing) cardRef.current?.focus();
    wasEditing.current = editing !== null;
  }, [editing]);

  const keys = useRef({ revealed, offered, reveal, rate, done, edit });
  keys.current = { revealed, offered, reveal, rate, done, edit };

  // The card is on screen before useEffect runs, and a key pressed then would be lost.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target) || somethingOpen()) return;
      const current = keys.current;
      if (current.done) return;
      if (event.key === 'e' || event.key === 'E') {
        event.preventDefault();
        if (!event.repeat) current.edit();
        return;
      }
      if (event.key === ' ') {
        event.preventDefault();
        if (!event.repeat && !current.revealed) current.reveal();
        return;
      }
      const rating = /^[1-9]$/.test(event.key) ? current.offered[Number(event.key) - 1] : undefined;
      if (!rating || event.repeat || !current.revealed) return;
      event.preventDefault();
      void current.rate(rating);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const sessionDecks = [...new Set(cards.map((shown) => deckTitles.get(shown.topicId)).filter(Boolean))].join(', ');
  const total = cards.length;
  const position = Math.min(index + 1, total);

  return (
    <div className="session">
      <header className="session-header">
        <Link to="/" className="session-end">
          <CloseIcon size={16} />
          End session
        </Link>
        <div className="session-progress">
          <div className="session-progress-labels">
            <span className="session-count">{`${done ? total : position} of ${total}`}</span>
            {sessionDecks && <span className="session-decks">{sessionDecks}</span>}
          </div>
          <div
            role="progressbar"
            aria-label="Session progress"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done ? total : index}
            className="session-track"
          >
            <div className="session-fill" style={{ width: `${total ? ((done ? total : index) / total) * 100 : 100}%` }} />
          </div>
        </div>
        <span className="session-left">{done ? 'Done' : `~${minutesFor(total - index)} min left`}</span>
      </header>

      <main className="session-main">
        {card ? (
          <div className="session-column">
            <CardView
              key={card.id}
              ref={cardRef}
              note={card}
              asked={cardAsks}
              deck={deckTitles.get(card.topicId)}
              revealed={revealed}
              onOpenNote={() => navigate(`/notes/${card.id}`)}
              onArchive={archive}
              onStopRevising={stopRevising}
              onEdit={edit}
            />
            <div className="session-actions">
              <button type="button" aria-label="Edit note" className="session-edit-open" onClick={edit}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 20h4l10-10-4-4L4 16v4z" />
                  <path d="M13.5 6.5l4 4" />
                </svg>
              </button>
              {revealed ? (
                <RatingButtons note={card} settings={settings} today={today} offered={offered} onRate={rate} />
              ) : (
                <button type="button" className="session-reveal" onClick={reveal}>
                  Show answer
                  <kbd className="session-kbd" data-on="dark">
                    Space
                  </kbd>
                </button>
              )}
            </div>
            <p className="session-hint">
              {settings.forgotButton
                ? 'Space shows the answer · 1 Forgot · 2 Hard · 3 Easy · E edits the note'
                : 'Space shows the answer · 1 Hard · 2 Easy · E edits the note'}
            </p>
          </div>
        ) : (
          <SessionComplete tally={tally} comingBack={comingBack} startedAt={startedAt} today={today} forgotButton={settings.forgotButton} />
        )}
      </main>
      {editing && (
        <EditPanel
          key={editing.id}
          userId={userId}
          note={editing}
          exercise={asked[editing.id]?.exercise.kind ?? 'recall'}
          deck={deckTitles.get(editing.topicId)}
          onDone={() => backToCard(editing.id)}
          onArchive={archive}
          onDelete={remove}
        />
      )}
    </div>
  );
}

function SessionFailed() {
  return (
    <div className="session">
      <main className="session-main">
        <section className="session-complete">
          <p role="alert" className="session-failed">
            Your notes couldn’t be read, so this session can’t start. Reload the page to try again.
          </p>
          <Link to="/" className="session-home">
            Back to home
          </Link>
        </section>
      </main>
    </div>
  );
}

function RatingButtons({
  note,
  settings,
  today,
  offered,
  onRate,
}: {
  note: ContentDocument;
  settings: RevisionSettings;
  today: Date;
  offered: ReviewRating[];
  onRate: (rating: ReviewRating) => void;
}) {
  const gaps = ratingGaps(note.reviewData, settings, today);
  const names = gapNames(Object.fromEntries(offered.map((rating) => [rating, gaps[rating]])));
  return (
    <div className="session-ratings" style={{ gridTemplateColumns: `repeat(${offered.length}, minmax(0, 1fr))` }}>
      {offered.map((rating, at) => (
        <button
          key={rating}
          type="button"
          className="session-rating"
          data-rating={rating}
          onClick={() => onRate(rating)}
        >
          <span className="session-rating-name">
            {rating} <kbd className="session-kbd">{at + 1}</kbd>
          </span>
          {isRevising(note) && <span className="session-rating-gap">{gaps[rating] <= 1 ? 'Tomorrow' : `Next in ${names[rating]}`}</span>}
        </button>
      ))}
    </div>
  );
}

const exerciseNames: Record<ExerciseKind, string> = {
  flashcard: 'Flashcard',
  cloze: 'Cloze',
  recall: 'Note',
  explain: 'Explain',
  relate: 'Relate',
};

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');

function CardView({
  note,
  asked,
  deck,
  revealed,
  onOpenNote,
  onArchive,
  onStopRevising,
  onEdit,
  ref,
}: {
  note: ContentDocument;
  asked: ExerciseCard | undefined;
  deck?: string;
  revealed: boolean;
  onOpenNote: () => void;
  onArchive: () => void;
  onStopRevising: () => void;
  onEdit: () => void;
  ref: Ref<HTMLElement>;
}) {
  const title = noteTitle(note);
  const exercise = asked?.exercise.kind ?? 'recall';

  return (
    <article ref={ref} tabIndex={-1} aria-label={exerciseNames[exercise]} className="session-card">
      <div className="session-card-top">
        <div className="session-card-labels">
          <span className="session-chip">{exerciseNames[exercise]}</span>
          {deck && <span className="session-card-deck">{deck}</span>}
        </div>
        <Menu
          trigger={
            <button type="button" aria-label="More options" className="session-more">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
          }
        >
          <MenuItem onClick={onOpenNote}>Open note</MenuItem>
          {isRevising(note) && <MenuItem onClick={onStopRevising}>Stop revising</MenuItem>}
          <MenuItem onClick={onArchive}>Archive</MenuItem>
        </Menu>
      </div>

      <div className="session-card-body">
        {exercise === 'flashcard' && <FlashcardFace note={note} revealed={revealed} />}
        {exercise === 'cloze' && <ClozeFace markdown={textOf(note.cloze?.text)} revealed={revealed} />}
        {exercise === 'recall' && (
          <NoteFace note={note} title={title} revealed={revealed} hint="Recall what you wrote in this note." />
        )}
        {asked && 'connection' in asked && (
          <RelateFace note={note} title={title} connection={asked.connection} neighbour={asked.neighbour} revealed={revealed} />
        )}
        {exercise === 'explain' && (
          <NoteFace
            note={note}
            title={title}
            revealed={revealed}
            hint="Explain it in your own words, aloud or in your head, then show the note to compare."
          />
        )}
      </div>

      {/* The title can be the answer, unless the card asks with it. */}
      {(revealed || exercise === 'recall' || exercise === 'explain') && (
        <button type="button" className="session-source" onClick={onEdit}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3h9l4 4v14H6z" />
            <path d="M14 3v5h5" />
          </svg>
          <span>From note: {title}</span>
        </button>
      )}
    </article>
  );
}

function Answer({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="session-answer">
      <span className="session-answer-label">{label}</span>
      {children}
    </div>
  );
}

function FlashcardFace({ note, revealed }: { note: ContentDocument; revealed: boolean }) {
  // The web falls back to the note's own title and content for a missing side.
  const front = textOf(note.flashcard?.front);
  const back = textOf(note.flashcard?.back) || textOf(note.content);
  const hint = textOf(note.flashcard?.hint);
  return (
    <>
      {front ? <Formatted markdown={front} className="session-prompt" /> : <p className="session-prompt">{noteTitle(note)}</p>}
      {!revealed && hint && <Formatted markdown={hint} className="session-card-hint" />}
      {revealed && (
        <Answer label="Answer">
          <Formatted markdown={back} className="session-answer-text" />
        </Answer>
      )}
    </>
  );
}

function ClozeFace({ markdown, revealed }: { markdown: string; revealed: boolean }) {
  return (
    <>
      <Formatted
        markdown={markdown}
        className="session-cloze"
        blank={(answer, number) =>
          revealed ? <mark className="session-filled">{answer}</mark> : <span className="session-blank">[{number}]</span>
        }
      />
      {!revealed && <p className="session-card-hint">Fill the blanks in your head, then show the answer.</p>}
    </>
  );
}

function NoteFace({ note, title, revealed, hint }: { note: ContentDocument; title: string; revealed: boolean; hint: string }) {
  return (
    <>
      <p className="session-prompt">{title}</p>
      {!revealed && <p className="session-card-hint">{hint}</p>}
      {revealed && (
        <Answer label="Your note">
          <Formatted markdown={textOf(note.content)} className="session-answer-text" />
        </Answer>
      )}
    </>
  );
}

function RelateFace({
  note,
  title,
  connection,
  neighbour,
  revealed,
}: {
  note: ContentDocument;
  title: string;
  connection: SavedConnection;
  neighbour: ContentDocument;
  revealed: boolean;
}) {
  const cue = noteTitle(neighbour);
  const question = relateQuestion(connection, note.id, cue);
  const reason = connection.reason?.trim();
  return (
    <>
      {!namesTitle(question, cue) && <p className="session-cue">{cue}</p>}
      <p className="session-prompt">{question}</p>
      {!revealed && <p className="session-card-hint">Recall the note it asks for, then show it to compare.</p>}
      {revealed && (
        <>
          <div className="session-answer">
            <span className="session-answer-label">Your note</span>
            <p className="session-answer-title">{title}</p>
            <Formatted markdown={textOf(note.content)} className="session-answer-text" />
          </div>
          {reason && (
            <Answer label="Why they connect">
              <p className="session-answer-text">{reason}</p>
            </Answer>
          )}
        </>
      )}
    </>
  );
}

function comesBack(count: number, rating: string, when: string) {
  return count === 1 ? `1 marked ${rating} comes back ${when}.` : `${count} marked ${rating} come back ${when}.`;
}

function SessionComplete({
  tally,
  comingBack,
  startedAt,
  today,
  forgotButton,
}: {
  tally: Tally;
  comingBack: Tally;
  startedAt: number;
  today: Date;
  forgotButton: boolean;
}) {
  const userId = useAuth().user!.id;
  const dates = useQuery('reviewDates', userId).data;
  const stillDue = useQuery('notesDueToday', userId, today).data?.length ?? 0;
  const [finishedAt] = useState(() => new Date());
  const revised = tally.Forgot + tally.Hard + tally.Easy;
  const minutes = Math.max(1, Math.round((finishedAt.getTime() - startedAt) / 60_000));
  const streak = dates ? reviewStreak(dates, finishedAt) : 0;
  const marked =
    [
      comingBack.Forgot ? comesBack(comingBack.Forgot, 'Forgot', 'tomorrow') : '',
      comingBack.Hard ? comesBack(comingBack.Hard, 'Hard', 'sooner') : '',
    ]
      .filter(Boolean)
      .join(' ') ||
    // A note out of revision marked Hard or Forgot doesn't come back, but it was marked.
    (tally.Forgot + tally.Hard > 0 ? '' : forgotButton ? 'Nothing marked Forgot or Hard.' : 'Nothing marked Hard.');

  return (
    <section className="session-complete" aria-labelledby="session-complete-title">
      <span className="session-complete-mark">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <div className="session-complete-text">
        <h1 id="session-complete-title">Session complete</h1>
        <p>{[`${notes(revised)} revised in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`, marked].filter(Boolean).join(' ')}</p>
        {stillDue > 0 && <p>{`${notes(stillDue)} ${stillDue === 1 ? 'is' : 'are'} still due today.`}</p>}
      </div>
      {streak > 0 && <span className="session-streak">{`${streak}-day streak`}</span>}
      <Link to="/" className="session-home">
        Back to home
      </Link>
    </section>
  );
}
