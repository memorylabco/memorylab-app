import type { DeckNotes } from '@memorylab/storage';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { ArchiveIcon, CheckIcon, ChevronRightIcon } from '../components/icons';
import { Popover } from '../components/Popover';
import { RadioGroup } from '../components/RadioGroup';
import { shortTitle, useToast } from '../components/Toast';
import { plural } from '../home/homeData';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { ColourPicker } from './ColourPicker';
import { topicChoices, type TopicPick } from './deckWrites';
import './DeckOptions.css';

export type DeckSummary = {
  title: string;
  color: string | undefined;
  topicId: string | null;
  topicPath: string[];
  archived: boolean;
  notes: number;
};

type View = 'main' | 'rename' | 'move';

/** Deck options: rename, colour, move to a topic, archive with Undo, and delete. */
export function DeckOptions({
  deckId,
  deck,
  onDeleting,
}: {
  deckId: string;
  deck: DeckSummary;
  /** Told when a delete starts, and when it fails, so the screen doesn't show the deck as deleted meanwhile. */
  onDeleting: (deleting: boolean) => void;
}) {
  const userId = useAuth().user?.id ?? '';
  const storage = useStorage();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('main');
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const change = async (write: () => Promise<unknown>, then?: () => void) => {
    setProblem(null);
    try {
      await write();
      then?.();
    } catch {
      setProblem(`Memory Lab couldn’t change ${deck.title}. Try again.`);
    }
  };

  const show = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setView('main');
      setProblem(null);
    }
  };

  const archive = async (archived: boolean) => {
    const name = shortTitle(deck.title);
    show(false);
    try {
      await storage.write('archiveDeck', userId, deckId, archived);
    } catch {
      toast.show({ title: `Memory Lab couldn’t ${archived ? 'archive' : 'restore'} ${name}. Try again.` });
      return;
    }
    if (!archived) {
      toast.show({ title: `${name} restored. Its notes come up for revision again.` });
      return;
    }
    toast.show({
      title: `${name} archived. It won’t come up in revision.`,
      action: {
        label: 'Undo',
        onClick: () =>
          void storage
            .write('archiveDeck', userId, deckId, false)
            .catch(() => toast.show({ title: `Memory Lab couldn’t bring ${name} back. Try again.` })),
      },
    });
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={show}
        title={<span className="ml-visually-hidden">Deck options</span>}
        trigger={
          <button type="button" className="deck-button deck-options" aria-label="Deck options" title="Deck options">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="1.8" />
              <circle cx="12" cy="12" r="1.8" />
              <circle cx="19" cy="12" r="1.8" />
            </svg>
          </button>
        }
      >
        {problem && (
          <p role="alert" className="deck-options-problem">
            {problem}
          </p>
        )}
        {view === 'rename' ? (
          <Rename
            title={deck.title}
            onCancel={() => setView('main')}
            onSave={(title) => change(() => storage.write('renameDeck', userId, deckId, title), () => show(false))}
          />
        ) : view === 'move' ? (
          <Move
            userId={userId}
            current={deck.topicId}
            onBack={() => setView('main')}
            onMove={(topic) => change(() => storage.write('moveDeck', userId, deckId, topic), () => setView('main'))}
          />
        ) : (
          <div className="deck-options-main">
            <Item icon={<PencilIcon />} onClick={() => setView('rename')}>
              Rename
            </Item>
            <div className="deck-options-colour">
              <ColourPicker
                value={deck.color ?? ''}
                onChange={(color) => void change(() => storage.write('colourDeck', userId, deckId, color))}
              />
            </div>
            <Item icon={<FolderIcon />} onClick={() => setView('move')}>
              <span className="deck-options-grow">Move to topic</span>
              <span className="deck-options-value">{deck.topicPath.join(' › ') || 'No topic'}</span>
              <ChevronRightIcon size={14} />
            </Item>
            <span className="deck-options-separator" />
            <Item icon={<ArchiveIcon />} onClick={() => void archive(!deck.archived)}>
              {deck.archived ? 'Restore deck' : 'Archive deck'}
            </Item>
            <Item
              icon={<TrashIcon />}
              danger
              onClick={() => {
                show(false);
                setAsking(true);
              }}
            >
              Delete deck…
            </Item>
          </div>
        )}
      </Popover>
      {/* Mounted only while open, so it asks afresh each time, with Keep them chosen. */}
      {asking && (
        <DeleteDeck
          deckId={deckId}
          deck={deck}
          onClose={() => setAsking(false)}
          onArchive={() => {
            setAsking(false);
            void archive(true);
          }}
          onDeleting={onDeleting}
        />
      )}
    </>
  );
}

function Item({ icon, danger, onClick, children }: { icon: ReactNode; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="deck-options-item" data-danger={danger || undefined} onClick={onClick}>
      {icon}
      {children}
    </button>
  );
}

function Rename({ title, onCancel, onSave }: { title: string; onCancel: () => void; onSave: (title: string) => Promise<void> }) {
  const id = useId();
  const [typed, setTyped] = useState(title);
  const [saving, setSaving] = useState(false);
  const name = typed.trim();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name || saving) return;
    setSaving(true);
    await onSave(name);
    setSaving(false);
  };
  return (
    <form className="deck-options-form" onSubmit={submit}>
      <label htmlFor={id} className="deck-options-label">
        Deck name
      </label>
      <input id={id} className="deck-options-input" value={typed} autoFocus onChange={(event) => setTyped(event.target.value)} />
      <div className="deck-options-buttons">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!name || saving}>
          Save
        </Button>
      </div>
    </form>
  );
}

function Move({
  userId,
  current,
  onBack,
  onMove,
}: {
  userId: string;
  current: string | null;
  onBack: () => void;
  onMove: (topic: TopicPick) => Promise<void>;
}) {
  const id = useId();
  const { data: topics } = useQuery('topics', userId);
  const [typed, setTyped] = useState('');
  const choices = [{ id: null, path: 'No topic' }, ...topicChoices(topics ?? [])];
  // Chosen once, so a new topic sent twice is still one topic.
  const [newId] = useState(() => crypto.randomUUID());
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typed.trim()) void onMove({ newId, title: typed });
  };

  return (
    <div className="deck-options-move">
      <button type="button" className="deck-options-back" aria-label="Back to deck options" onClick={onBack}>
        <ChevronRightIcon size={14} className="deck-options-back-icon" />
        Move to topic
      </button>
      <ul className="deck-options-topics">
        {choices.map((choice) => {
          const on = choice.id === current;
          return (
            <li key={choice.id ?? ''}>
              <button
                type="button"
                className="deck-options-topic"
                aria-pressed={on}
                onClick={() => (on ? onBack() : void onMove(choice.id))}
              >
                <span className="deck-options-grow">{choice.path}</span>
                {on && <CheckIcon size={16} />}
              </button>
            </li>
          );
        })}
      </ul>
      <span className="deck-options-separator" />
      <form className="deck-options-new-topic" onSubmit={submit}>
        <label htmlFor={id} className="deck-options-label">
          Or a new topic
        </label>
        <div className="deck-options-row">
          <input
            id={id}
            className="deck-options-input"
            placeholder="Topic name"
            value={typed}
            autoFocus
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={!typed.trim()}>
            Move
          </Button>
        </div>
      </form>
    </div>
  );
}

function DeleteDeck({
  deckId,
  deck,
  onClose,
  onArchive,
  onDeleting,
}: {
  deckId: string;
  deck: DeckSummary;
  onClose: () => void;
  onArchive: () => void;
  onDeleting: (deleting: boolean) => void;
}) {
  const userId = useAuth().user?.id ?? '';
  const storage = useStorage();
  const toast = useToast();
  const navigate = useNavigate();
  const [notes, setNotes] = useState<DeckNotes>('keep');
  const [problem, setProblem] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const dropping = notes === 'delete' && deck.notes > 0;

  const remove = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(false);
    onDeleting(true);
    try {
      const count = await storage.write('removeDeck', userId, deckId, dropping ? 'delete' : 'keep');
      onClose();
      navigate(!dropping && count > 0 ? '/notes?filter=ungrouped' : '/notes');
      toast.show({
        title: dropping
          ? `${deck.title} and its ${plural(count, 'note')} deleted.`
          : count > 0
            ? `${deck.title} deleted. Its ${plural(count, 'note')} ${count === 1 ? 'is' : 'are'} in Ungrouped.`
            : `${deck.title} deleted.`,
      });
    } catch {
      setProblem(true);
      onDeleting(false);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next && !sending.current) onClose();
      }}
      title={`Delete ${deck.title}?`}
      description={deck.notes > 0 ? `What happens to its ${plural(deck.notes, 'note')}?` : 'It has no notes.'}
      actions={
        <>
          <AlertDialogClose disabled={busy}>Cancel</AlertDialogClose>
          <Button size="lg" disabled={busy} onClick={onArchive}>
            Archive instead
          </Button>
          <Button variant="danger" size="lg" disabled={busy} onClick={() => void remove()}>
            {dropping ? 'Delete deck and notes' : 'Delete deck'}
          </Button>
        </>
      }
    >
      {problem && (
        <p role="alert" className="deck-options-problem">
          Memory Lab couldn’t delete {deck.title}. Nothing was changed. Try again.
        </p>
      )}
      {deck.notes > 0 && (
        <RadioGroup
          label={<span className="ml-visually-hidden">Its notes</span>}
          options={[
            {
              value: 'keep',
              label: 'Keep them',
              description: 'They move to Ungrouped in All notes, with their cards and revision dates.',
            },
            { value: 'delete', label: 'Delete them too', description: 'The notes and their cards are deleted on every device.' },
          ]}
          value={notes}
          disabled={busy}
          onValueChange={(next) => {
            if (!sending.current) setNotes(next);
          }}
        />
      )}
      <p className="deck-options-hint">To keep the deck but stop revising it, archive it instead.</p>
    </AlertDialog>
  );
}

function PencilIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4l10-10-4-4L4 16v4z" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7h6l2 2h10v10H3z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}
