import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import type { ContentDocument } from '@memorylab/core';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';

import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { CloseIcon } from '../components/icons';
import { Menu, MenuItem } from '../components/Menu';
import { canSaveCloze, canSaveFlashcard } from '../notes/details/fields';
import { NoteTextEditor, type Flush } from '../notes/NoteScreen';
import { useQuery, useStorage } from '../storage/StorageProvider';
import type { CardFields } from './cardFields';
import type { Exercise } from './revision';
import './EditPanel.css';

type CardKind = 'flashcard' | 'cloze';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// A pause this long in typing saves the card, as the note's editor saves its text.
const pause = 800;

const fieldsOf = (note: ContentDocument, kind: CardKind): CardFields =>
  kind === 'flashcard' ? { front: text(note.flashcard?.front), back: text(note.flashcard?.back) } : { text: text(note.cloze?.text) };

const ready = (fields: CardFields) =>
  'text' in fields ? canSaveCloze({ title: '', text: fields.text }) : canSaveFlashcard({ ...fields, hint: '' });

/** Saves the card's fields after a pause in typing, and at once on `flush`, which resolves once storage has answered. */
function useCardSaver(userId: string, note: ContentDocument, kind: CardKind) {
  const storage = useStorage();
  const [fields, setFields] = useState(() => fieldsOf(note, kind));
  const [failed, setFailed] = useState(false);
  const saver = useRef({ fields, edited: 0, sent: 0, saved: 0, timer: 0, dropped: false, replies: new Set<Promise<unknown>>() });

  const send = () => {
    const state = saver.current;
    window.clearTimeout(state.timer);
    if (state.sent === state.edited || !ready(state.fields)) return;
    const revision = (state.sent = state.edited);
    const reply = storage.write('saveCardFields', userId, note.id, state.fields).then(
      () => {
        state.saved = Math.max(state.saved, revision);
        if (state.saved === state.sent) setFailed(false);
      },
      () => {
        if (revision !== state.sent) return;
        state.sent = state.saved;
        setFailed(true);
      },
    );
    state.replies.add(reply);
    void reply.finally(() => state.replies.delete(reply));
  };

  const change = (next: CardFields) => {
    const state = saver.current;
    state.fields = next;
    state.edited += 1;
    setFields(next);
    window.clearTimeout(state.timer);
    state.timer = window.setTimeout(send, pause);
  };

  /** Resolves with what keeps the card from being saved, if anything does. */
  const flush = async (): Promise<string | null> => {
    const state = saver.current;
    send();
    while (state.replies.size > 0) await Promise.allSettled([...state.replies]);
    if (state.saved === state.edited) return null;
    if (ready(state.fields)) return 'Memory Lab couldn’t save this card. Try again.';
    return kind === 'flashcard' ? 'A flashcard needs a front and a back.' : 'A cloze needs at least one blank, typed in {{ }}.';
  };

  /** Keeps the edits not yet sent from being saved, as the note is deleted, until `keep` takes them back. */
  const drop = () => {
    window.clearTimeout(saver.current.timer);
    saver.current.dropped = true;
  };

  const keep = () => {
    const state = saver.current;
    state.dropped = false;
    if (state.sent !== state.edited) state.timer = window.setTimeout(send, pause);
  };

  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(
    () => () => {
      if (!saver.current.dropped) sendRef.current();
    },
    [],
  );

  return { fields, failed, change, flush, drop, keep };
}

type CardSaver = { flush: () => Promise<string | null>; drop: () => void; keep: () => void };

/**
 * The note behind a revision card, in a side panel over the session. Done saves the note and the card, and goes back
 * only once storage has them.
 */
export function EditPanel({
  userId,
  note,
  exercise,
  deck,
  onDone,
  onArchive,
  onDelete,
}: {
  userId: string;
  note: ContentDocument;
  exercise: Exercise;
  deck?: string;
  /** Closes the panel once the note and its card are saved, or rejects if the note can't be read again. */
  onDone: () => Promise<void>;
  onArchive: () => void;
  /** Resolves to whether the note was deleted. */
  onDelete: () => Promise<boolean>;
}) {
  const storage = useStorage();
  const flushNote = useRef<Flush | null>(null);
  const card = useRef<CardSaver | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Nothing in the panel changes the note meanwhile, so what goes back to the card is what was saved.
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const popup = useRef<HTMLDivElement>(null);

  const stillStored = () =>
    storage.read('getDocument', userId, note.id).then(
      (stored) => stored !== undefined,
      () => true,
    );

  const done = async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    setProblem(null);
    try {
      const status = (await flushNote.current?.()) ?? 'saved';
      if (status === 'conflict') return setProblem('Choose a version of the note before going back to the card.');
      if (status !== 'saved') return setProblem('Memory Lab couldn’t save this note. Try again.');
      const cardProblem = (await card.current?.flush()) ?? null;
      // A note deleted elsewhere can't take the card's fix, and going back takes it out of the session.
      if (cardProblem && (await stillStored())) return setProblem(cardProblem);
      await onDone().catch(() => setProblem('Memory Lab couldn’t open the card again. Try again.'));
    } finally {
      closingRef.current = false;
      setClosing(false);
    }
  };

  const archive = () => {
    if (!closingRef.current) onArchive();
  };

  const remove = async () => {
    if (closingRef.current) return;
    card.current?.drop();
    setConfirmDelete(false);
    if (!(await onDelete())) card.current?.keep();
  };

  return (
    <BaseDialog.Root open onOpenChange={(next) => !next && void done()}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="ml-dialog-backdrop" />
        {/* The session moves the focus to the card. */}
        <BaseDialog.Popup ref={popup} className="session-edit" initialFocus={popup} finalFocus={false}>
          <div className="session-edit-header">
            <div className="session-edit-heading">
              <BaseDialog.Title className="session-edit-title">Edit note</BaseDialog.Title>
              <BaseDialog.Description className="session-edit-subtitle">
                {deck ? `${deck} · Saved as you type` : 'Saved as you type'}
              </BaseDialog.Description>
            </div>
            <Menu
              trigger={
                <Button variant="ghost" size="lg" iconOnly aria-label="Note options" className="session-edit-round" disabled={closing}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="5" cy="12" r="1.8" />
                    <circle cx="12" cy="12" r="1.8" />
                    <circle cx="19" cy="12" r="1.8" />
                  </svg>
                </Button>
              }
            >
              <MenuItem onClick={archive}>Archive</MenuItem>
              <MenuItem danger onClick={() => setConfirmDelete(true)}>
                Delete
              </MenuItem>
            </Menu>
            <Button
              variant="ghost"
              size="lg"
              iconOnly
              aria-label="Close and go back to the card"
              className="session-edit-round"
              onClick={() => void done()}
            >
              <CloseIcon />
            </Button>
          </div>

          {/* Its controls, such as the toolbar, could change the note after it was saved. */}
          <fieldset className="session-edit-body" disabled={closing}>
            <NoteTextEditor userId={userId} id={note.id} flush={flushNote} readOnly={closing} />
            {exercise === 'recall' || exercise === 'explain' ? (
              <p className="session-edit-plain">This card asks for the note as written.</p>
            ) : (
              <CardEditor userId={userId} id={note.id} kind={exercise} saver={card} />
            )}
          </fieldset>

          <div className="session-edit-footer">
            {problem ? (
              <p role="alert" className="session-edit-problem">
                {problem}
              </p>
            ) : (
              <span className="session-edit-note">The card stays unrated until you answer it.</span>
            )}
            <Button variant="primary" size="lg" onClick={() => void done()}>
              Done · back to card
              <kbd className="session-kbd" data-on="dark">
                Esc
              </kbd>
            </Button>
          </div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>

      <AlertDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this note?"
        description="It’s deleted on every device you sync, and can’t be brought back."
        actions={
          <>
            <AlertDialogClose>Cancel</AlertDialogClose>
            <Button variant="danger" size="lg" onClick={() => void remove()}>
              Delete note
            </Button>
          </>
        }
      />
    </BaseDialog.Root>
  );
}

// The card's fields open with the note as stored, which may be newer than the session's copy.
function CardEditor({
  userId,
  id,
  kind,
  saver,
}: {
  userId: string;
  id: string;
  kind: CardKind;
  saver: RefObject<CardSaver | null>;
}) {
  const { data: note } = useQuery('getDocument', userId, id);
  const [opened, setOpened] = useState<ContentDocument>();
  if (!opened && note) setOpened(note);
  return opened ? <CardFieldsForm userId={userId} note={opened} kind={kind} saver={saver} /> : null;
}

function CardFieldsForm({
  userId,
  note,
  kind,
  saver,
}: {
  userId: string;
  note: ContentDocument;
  kind: CardKind;
  saver: RefObject<CardSaver | null>;
}) {
  const { fields, failed, change, flush, drop, keep } = useCardSaver(userId, note, kind);
  saver.current = { flush, drop, keep };
  const field = (label: string, value: string, rows: number, onChange: (value: string) => void) => (
    <Field label={label} value={value} rows={rows} onChange={onChange} />
  );

  return (
    <section className="session-edit-card" aria-label="The card you’re on">
      <span className="session-edit-chip">{kind === 'flashcard' ? 'Flashcard' : 'Cloze'} · the card you’re on</span>
      {'text' in fields ? (
        <>
          {field('Cloze text', fields.text, 3, (text) => change({ text }))}
          <span className="session-edit-help">Type {'{{ }}'} around the words to blank.</span>
        </>
      ) : (
        <>
          {field('Front', fields.front, 2, (front) => change({ ...fields, front }))}
          {field('Back', fields.back, 3, (back) => change({ ...fields, back }))}
        </>
      )}
      {failed && (
        <p role="alert" className="session-edit-problem">
          Memory Lab couldn’t save this card. Keep typing or press Done to try again.
        </p>
      )}
    </section>
  );
}

function Field({ label, value, rows, onChange }: { label: string; value: string; rows: number; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="session-edit-field">
      <label htmlFor={id} className="session-edit-label">
        {label}
      </label>
      <textarea
        id={id}
        className="session-edit-input"
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
