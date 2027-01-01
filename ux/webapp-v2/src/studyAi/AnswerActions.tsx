import type { Message, ReadSource } from '@memorylab/agent';
import { withoutWebLinks } from '@memorylab/agent/answerText';
import type { MissedQuestion } from '@memorylab/agent/quiz';
import { FIRST_SOURCES, readNotice } from '@memorylab/agent/sources';
import { deckColor, type ContentDocument } from '@memorylab/core';
import { formulasForNote } from '@memorylab/core/formulas';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { Button } from '../components/Button';
import { ChevronDownIcon } from '../components/icons';
import { Menu, MenuItem } from '../components/Menu';
import { useToast } from '../components/Toast';
import { draftMarkdown } from '../pages/extract/draftMarkdown';
import { extractNotes } from '../pages/extract/extractNotes';
import { useQuery } from '../storage/StorageProvider';
import { suggestForCapture } from '../suggestions/captureSuggest';
import { useUnsavedText } from '../update/typedText';
import { ReviewedChanges } from './ChangesCard';
import { Reply } from './Reply';
import type { StudyAi } from './useStudyAi';

type AnswerMessage = Extract<Message, { role: 'assistant' }>;

type Result = Extract<Message, { role: 'operation-result' }>;

/** A new note to check before it is saved, with a flashcard when `flashcard` is set. */
type NoteDraft = {
  title: string;
  content: string;
  deckId: string | null;
  flashcard?: { front: string; back: string; hint: string };
};

/** The note being made from the answer; `term` names the key term its flashcard is drafted from. */
type Making =
  | { step: 'drafting' | 'failed'; title: string; content: string; term?: string }
  | { step: 'checking' | 'saving'; draft: NoteDraft; term?: string; unsaved?: boolean };

type Made = { batch: string; draft: NoteDraft; term?: string };

const titleOf = (doc: ContentDocument | undefined) => (typeof doc?.title === 'string' && doc.title.trim() ? doc.title : 'Untitled');

function CardsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="7" width="12" height="14" rx="2" />
      <path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </svg>
  );
}

function NewNoteIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M12 11v6M9 14h6" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
    </svg>
  );
}

function Source({ userId, source, decks }: { userId: string; source: ReadSource; decks: ContentDocument[] }) {
  const { data: doc } = useQuery('getDocument', userId, source.id);
  // Deleted since, or not read yet.
  if (doc?.contentType !== (source.page ? 'page' : 'note')) return <span className="study-ai-source">{source.title || 'Untitled'}</span>;
  const deck = decks.find((candidate) => candidate.id === doc.topicId);
  const color = deck && deckColor(deck);
  return (
    <Link to={`/${source.page ? 'pages' : 'notes'}/${source.id}`} className="study-ai-source">
      {!source.page && <span className="study-ai-source-swatch" style={color ? { backgroundColor: color } : undefined} aria-hidden="true" />}
      {titleOf(doc)}
    </Link>
  );
}

/** What the answer was given to read, each as it is now. */
function Sources({ userId, message, decks }: { userId: string; message: AnswerMessage; decks: ContentDocument[] }) {
  const [all, setAll] = useState(false);
  const { read = [] } = message;
  const notice = <p className="study-ai-hint study-ai-read">{readNotice(message)}</p>;
  if (!read.length) return notice;
  const shown = all ? read : read.slice(0, FIRST_SOURCES);
  return (
    <div className="study-ai-read">
      {notice}
      <div className="study-ai-sources">
        {shown.map((source) => (
          <Source key={source.id} userId={userId} source={source} decks={decks} />
        ))}
        {shown.length < read.length && (
          <button type="button" className="study-ai-source" onClick={() => setAll(true)}>
            {read.length - shown.length} more
          </button>
        )}
      </div>
    </div>
  );
}

function DraftCard({
  draft,
  decks,
  saving,
  unsaved,
  onChange,
  onSave,
  onCancel,
}: {
  draft: NoteDraft;
  decks: ContentDocument[];
  saving: boolean;
  unsaved?: boolean;
  onChange: (draft: NoteDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const heading = useId();
  const { flashcard } = draft;
  const deck = decks.find((candidate) => candidate.id === draft.deckId);
  const ready = draft.title.trim() && (flashcard ? flashcard.front.trim() && flashcard.back.trim() : draft.content.trim());
  // A flashcard is drafted only later, when the person may be typing elsewhere.
  const opensOnPress = !flashcard;
  const field = (label: string, value: string, change: (value: string) => void, rows?: number) => (
    <label className="study-ai-draft-field">
      {label}
      {rows ? (
        <textarea className="study-ai-answer study-ai-change-content" rows={rows} value={value} disabled={saving} onChange={(event) => change(event.target.value)} />
      ) : (
        <input className="study-ai-answer" value={value} disabled={saving} autoFocus={opensOnPress} onChange={(event) => change(event.target.value)} />
      )}
    </label>
  );
  return (
    <div role="group" aria-labelledby={heading} className="study-ai-changes" data-state="pending">
      <span id={heading} className="study-ai-changes-title">
        {flashcard ? 'New flashcard' : 'New note'}
      </span>
      <span className="study-ai-change-edit">
        {field('Title', draft.title, (title) => onChange({ ...draft, title }))}
        {flashcard ? (
          <>
            {field('Front', flashcard.front, (front) => onChange({ ...draft, flashcard: { ...flashcard, front } }), 2)}
            {field('Back', flashcard.back, (back) => onChange({ ...draft, flashcard: { ...flashcard, back } }), 2)}
          </>
        ) : (
          field('Text', draft.content, (content) => onChange({ ...draft, content }), 4)
        )}
      </span>
      <span className="study-ai-hint">In {deck ? titleOf(deck) : 'Ungrouped'}</span>
      {unsaved && (
        <p role="alert" className="study-ai-failed">
          Memory Lab couldn’t save this note. Try again.
        </p>
      )}
      <div className="study-ai-changes-actions">
        <Button variant="primary" disabled={saving || !ready} onClick={onSave}>
          {flashcard ? 'Save flashcard' : 'Save note'}
        </Button>
        <Button variant="ghost" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

// A saved note shows as the review card shows a change Study AI applied.
const savedResult = (made: Made, decks: ContentDocument[]): Result => {
  const deck = decks.find((candidate) => candidate.id === made.draft.deckId);
  const payload = { title: made.draft.title, ...(deck ? { deckTitle: titleOf(deck) } : {}) };
  return {
    role: 'operation-result',
    content: '',
    plan: { description: '', actions: [{ type: 'create_note', label: made.draft.title, payload }] },
    approved: true,
    index: 0,
    total: 1,
    batch: made.batch,
  };
};

const cardForNote = ({ front, back, hint }: NonNullable<NoteDraft['flashcard']>) => ({
  front: formulasForNote(front),
  back: formulasForNote(back),
  hint: formulasForNote(hint),
});

/** Makes new notes from an answer, each checked first and saved as a batch Undo takes back. */
function useMaking(ai: StudyAi, online: boolean, onAdded: () => void) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const decks = useQuery('decks', userId).data ?? [];
  const archived = useQuery('archivedDecks', userId).data ?? [];
  const [making, setMaking] = useState<Making | null>(null);
  const [made, setMade] = useState<Made[]>([]);
  useUnsavedText(making?.step === 'checking' || making?.step === 'saving');
  const saving = useRef(false);
  const drafting = useRef<AbortController | null>(null);
  useEffect(() => () => drafting.current?.abort(), []);

  // A card to check isn't scrolled to: its Save would come under a second press of the button that asked for it.
  const added = making?.step === 'drafting' || making?.step === 'failed' || (making?.step === 'checking' && making.unsaved);
  useLayoutEffect(() => {
    if (added) onAdded();
  }, [making?.step, added]);

  function draftFlashcard(title: string, answer: string, term?: string) {
    if (!user) return;
    const content = formulasForNote(answer);
    drafting.current?.abort();
    const controller = (drafting.current = new AbortController());
    setMaking({ step: 'drafting', title, content, term });
    const sent = { kind: 'flashcard' as const, title, content, decks: decks.map((deck) => ({ id: deck.id, title: titleOf(deck) })), tags: [] };
    suggestForCapture(authorisedFetch(contentApiUrl, user.idToken), sent, controller.signal).then(
      ({ flashcard, deckId }) => {
        if (controller.signal.aborted) return;
        setMaking(flashcard ? { step: 'checking', draft: { title, content, deckId, flashcard: cardForNote(flashcard) }, term } : { step: 'failed', title, content, term });
      },
      () => {
        if (!controller.signal.aborted) setMaking({ step: 'failed', title, content, term });
      },
    );
  }

  async function save(draft: NoteDraft, term?: string) {
    if (saving.current) return;
    saving.current = true;
    setMaking({ step: 'saving', draft, term });
    try {
      const { title, content, deckId, flashcard } = draft;
      const batch = await ai.saveNote({ title, content, tags: [], topicId: deckId, isArchived: false, ...(flashcard ? { flashcard } : {}) });
      setMade((before) => [...before, { batch, draft, term }]);
      setMaking(null);
    } catch {
      setMaking({ step: 'checking', draft, term, unsaved: true });
    } finally {
      saving.current = false;
    }
  }

  const cancel = () => {
    drafting.current?.abort();
    setMaking(null);
  };

  const check = (draft: NoteDraft) => {
    drafting.current?.abort();
    setMaking({ step: 'checking', draft });
  };

  const cards: ReactNode = (
    <>
      {made.map((one) => (
        <ReviewedChanges key={one.batch} results={[savedResult(one, decks)]} undo={ai.undoState(one.batch)} onUndo={() => void ai.undo(one.batch)} />
      ))}
      {making?.step === 'drafting' && (
        <p role="status" className="study-ai-hint">
          Drafting a flashcard…
        </p>
      )}
      {making?.step === 'failed' && (
        <div className="study-ai-making-failed">
          <p role="alert">Study AI couldn’t draft a flashcard.</p>
          <Button size="sm" disabled={!online} onClick={() => draftFlashcard(making.title, making.content, making.term)}>
            Try again
          </Button>
          <Button size="sm" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        </div>
      )}
      {(making?.step === 'checking' || making?.step === 'saving') && (
        <DraftCard
          key={making.draft.flashcard ? 'flashcard' : 'note'}
          draft={making.draft}
          decks={decks}
          saving={making.step === 'saving'}
          unsaved={making.unsaved}
          onChange={(draft) => setMaking({ ...making, draft })}
          onSave={() => void save(making.draft, making.term)}
          onCancel={cancel}
        />
      )}
    </>
  );

  const madeTerm = (term: string) => made.some((one) => one.term === term && ai.undoState(one.batch)?.status !== 'undone');

  return {
    userId,
    chipDecks: [...decks, ...archived],
    drafting: making?.step === 'drafting',
    // A save in flight ends by clearing the draft, so nothing else starts one meanwhile.
    saving: making?.step === 'saving',
    cards,
    madeTerm,
    draftFlashcard,
    check,
  };
}

/** Up to the first ten words of the selection, as the title of a note made from its explanation. */
const quoteTitle = (quote: string) => quote.trim().split(/\s+/).slice(0, 10).join(' ');

function KeyTerms({
  text,
  online,
  busy,
  made,
  onDraft,
  onAdded,
}: {
  text: string;
  online: boolean;
  busy: boolean;
  made: (term: string) => boolean;
  onDraft: (term: { title: string; content: string }) => void;
  onAdded: () => void;
}) {
  const { user } = useAuth();
  const [terms, setTerms] = useState<{ title: string; content: string }[]>([]);

  useEffect(() => {
    setTerms([]);
    if (!online || !user) return;
    const controller = new AbortController();
    extractNotes(authorisedFetch(contentApiUrl, user.idToken), text, controller.signal).then(
      (found) => !controller.signal.aborted && setTerms(found),
      () => {},
    );
    return () => controller.abort();
  }, [text, online, user]);
  useLayoutEffect(() => {
    if (terms.length) onAdded();
  }, [terms]);

  if (!online || terms.length === 0) return null;
  return (
    <div role="group" aria-label="Key terms" className="study-ai-terms">
      <span className="study-ai-label">Key terms · make cards</span>
      <div className="study-ai-term-list">
        {terms.map((term, index) => {
          const done = made(term.title);
          return (
            <button key={index} type="button" className="study-ai-term" data-made={done || undefined} disabled={done || busy} onClick={() => onDraft(term)}>
              {done ? '✓' : '+'} {term.title}
            </button>
          );
        })}
      </div>
      <span className="study-ai-hint">Each one drafts a flashcard for you to check.</span>
    </div>
  );
}

/** Asks the question missed again, or offers them to pick from when there are several. */
function AskAgain({ missed, onAsk, disabled }: { missed: MissedQuestion[]; onAsk: (question: MissedQuestion) => void; disabled: boolean }) {
  const [only, ...others] = missed;
  if (!only) return null;
  const button = (onClick?: () => void) => (
    <Button size="sm" disabled={disabled} onClick={onClick}>
      Ask me again
      {others.length > 0 && <ChevronDownIcon size={14} />}
    </Button>
  );
  if (others.length === 0) return button(() => onAsk(only));
  return (
    <Menu align="start" trigger={button()}>
      {missed.map((question, i) => (
        <MenuItem key={i} disabled={disabled} onClick={() => onAsk(question)}>
          {question.question}
        </MenuItem>
      ))}
    </Menu>
  );
}

/**
 * An answer, with the notes it read, and what can be made of it: a flashcard on a new note, a note, or a copy. An
 * explanation offers its key terms to draft flashcards from, a note, and a quiz on the selection instead.
 */
export function Answer({
  message,
  ai,
  title,
  online,
  writing = false,
  settles = false,
  explaining,
  askAgain,
  onAdded,
}: {
  message: AnswerMessage;
  ai: StudyAi;
  title: string;
  online: boolean;
  /** The answer is still being written, so there is nothing to make of it yet. */
  writing?: boolean;
  /** The reply only says what became of proposed changes, so there is nothing in it to make a note of. */
  settles?: boolean;
  /** Given for an explanation of a selection, whose actions it holds. */
  explaining?: { quote: string; onQuiz?: () => void };
  /** Given for an answer after a quiz: the questions missed in it, and what asks one again. */
  askAgain?: { missed: MissedQuestion[]; onAsk: (question: MissedQuestion) => void };
  /** Called as something is added under the answer after it is finished. */
  onAdded: () => void;
}) {
  const toast = useToast();
  const { userId, chipDecks, drafting, saving, cards, madeTerm, draftFlashcard, check } = useMaking(ai, online, onAdded);
  const text = withoutWebLinks(message.content).trim();
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => toast.show({ title: 'Answer copied' }),
      () => toast.show({ title: 'Couldn’t copy the answer.' }),
    );
  return (
    <div role={writing ? undefined : 'group'} aria-label={writing ? undefined : explaining ? 'Explanation' : 'Answer'} className="study-ai-answer-block">
      <Reply writing={writing} markdown={message.content} />
      {!writing && <Sources userId={userId} message={message} decks={chipDecks} />}
      {writing ? null : explaining ? (
        <>
          <KeyTerms
            text={text}
            online={online}
            busy={drafting || saving}
            made={madeTerm}
            onDraft={(term) => draftFlashcard(term.title, draftMarkdown(term.content), term.title)}
            onAdded={onAdded}
          />
          <div className="study-ai-actions">
            <Button size="sm" disabled={saving} onClick={() => check({ title: quoteTitle(explaining.quote), content: formulasForNote(text), deckId: null })}>
              Save as note
            </Button>
            {explaining.onQuiz && (
              <Button size="sm" disabled={!online} onClick={explaining.onQuiz}>
                Quiz me on this
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="study-ai-actions">
          {!settles && (
            <>
              <Button size="sm" disabled={!online || drafting || saving} onClick={() => draftFlashcard(title, text)}>
                <CardsIcon />
                Make a flashcard
              </Button>
              <Button size="sm" disabled={saving} onClick={() => check({ title, content: formulasForNote(text), deckId: null })}>
                <NewNoteIcon />
                Save as note
              </Button>
              {askAgain && <AskAgain {...askAgain} disabled={!online || ai.busy} />}
            </>
          )}
          <Button size="sm" iconOnly aria-label="Copy answer" onClick={() => void copy()}>
            <CopyIcon />
          </Button>
        </div>
      )}
      {cards}
    </div>
  );
}
