import { useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { PageIcon } from '../components/icons';
import { RadioGroup } from '../components/RadioGroup';
import { useToast } from '../components/Toast';
import { plural } from '../home/homeData';
import { useToday } from '../revision/useToday';
import { useQuery, useStorage } from '../storage/StorageProvider';
import type { DeckNotes } from '../decks/deckWrites';
import type { ArchivedDeck, ArchivedNote, ArchivedPage } from './archiveContent';
import { archivedOn } from './archivedOn';
import './Archive.css';

const titled = (title: unknown, fallback: string) => (typeof title === 'string' && title.trim() ? title : fallback);
const colour = (color: unknown) => (typeof color === 'string' ? { backgroundColor: color } : undefined);

export function Archive() {
  const userId = useAuth().user?.id ?? '';
  const { today } = useToday();
  const { data, error } = useQuery('archiveContent', userId);
  const empty = data && data.decks.length + data.pages.length + data.notes.length === 0;

  return (
    <div className="archive">
      <div className="archive-heading">
        <h1>Archive</h1>
        <p>
          Archived decks, pages and notes stay searchable. Archived decks and notes never come up in revision. Restore one to
          bring it back.
        </p>
      </div>
      {error && (
        <p role="alert" className="archive-error">
          Memory Lab couldn’t read your archive. {error.message}
        </p>
      )}
      {empty && <p className="archive-empty">Nothing is archived.</p>}
      {data && data.decks.length > 0 && (
        <Section title={`Decks · ${data.decks.length}`} layout="cards">
          {data.decks.map((deck) => (
            <DeckItem key={deck.id} deck={deck} today={today} />
          ))}
        </Section>
      )}
      {data && data.pages.length > 0 && (
        <Section title={`Pages · ${data.pages.length}`} layout="rows">
          {data.pages.map((page) => (
            <PageItem key={page.id} page={page} today={today} />
          ))}
        </Section>
      )}
      {data && data.notes.length > 0 && (
        <Section title={`Notes · ${data.notes.length}`} layout="rows">
          {data.notes.map((note) => (
            <NoteItem key={note.id} note={note} today={today} />
          ))}
        </Section>
      )}
    </div>
  );
}

function Section({ title, layout, children }: { title: string; layout: 'cards' | 'rows'; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="archive-section">
      <h2 id={id}>{title}</h2>
      <ul className="archive-list" data-layout={layout}>
        {children}
      </ul>
    </section>
  );
}

/** Runs a restore, saying in a toast whether it worked. */
function useRestore() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const restore = async (title: string, write: () => Promise<unknown>, done: string) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await write();
      toast.show({ title: done });
    } catch {
      toast.show({ title: `Memory Lab couldn’t restore ${title}. Try again.` });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return { busy, restore };
}

function RestoreButton({ title, busy, size, onClick }: { title: string; busy: boolean; size: 'sm' | 'md'; onClick: () => void }) {
  return (
    <Button size={size} aria-label={`Restore ${title}`} disabled={busy} onClick={onClick}>
      {size === 'md' && <RestoreIcon />}
      Restore
    </Button>
  );
}

function DeckItem({ deck, today }: { deck: ArchivedDeck; today: Date }) {
  const userId = useAuth().user?.id ?? '';
  const storage = useStorage();
  const { busy, restore } = useRestore();
  const [deleting, setDeleting] = useState(false);
  const title = titled(deck.title, 'Untitled deck');
  return (
    <li className="archive-deck">
      <span aria-hidden="true" className="archive-deck-swatch" style={colour(deck.color)} />
      <span className="archive-item-text">
        <span className="archive-item-title">{title}</span>
        <span className="archive-item-meta">
          {plural(deck.notes, 'note')} · {archivedOn(deck.archivedAt, today)}
        </span>
      </span>
      <RestoreButton
        title={title}
        busy={busy}
        size="md"
        onClick={() =>
          void restore(
            title,
            () => storage.write('archiveDeck', userId, deck.id, false),
            `${title} restored. Its notes come up for revision again.`,
          )
        }
      />
      <Button
        variant="danger-outline"
        iconOnly
        aria-label={`Delete ${title} for good`}
        disabled={busy}
        onClick={() => setDeleting(true)}
      >
        <TrashIcon />
      </Button>
      {deleting && <DeleteDeck deckId={deck.id} title={title} notes={deck.notes} onClose={() => setDeleting(false)} />}
    </li>
  );
}

function PageItem({ page, today }: { page: ArchivedPage; today: Date }) {
  const userId = useAuth().user?.id ?? '';
  const storage = useStorage();
  const { busy, restore } = useRestore();
  const title = titled(page.title, 'Untitled page');
  const meta = [
    ...(page.parentTitle === null ? [] : [`From ${titled(page.parentTitle, 'Untitled page')}`]),
    archivedOn(page.archivedAt, today),
    ...(page.subPages === 0
      ? []
      : [page.subPages === 1 ? 'its sub-page is archived with it' : `its ${page.subPages} sub-pages are archived with it`]),
  ];
  const done =
    page.subPages === 0
      ? `${title} restored.`
      : `${title} restored, with its ${page.subPages === 1 ? 'sub-page' : `${page.subPages} sub-pages`}.`;
  return (
    <li className="archive-row">
      <PageIcon className="archive-page-icon" size={18} />
      <Link to={`/pages/${page.id}`} className="archive-item-text">
        <span className="archive-item-title">{title}</span>
        <span className="archive-item-meta">{meta.join(' · ')}</span>
      </Link>
      <RestoreButton
        title={title}
        busy={busy}
        size="sm"
        onClick={() => void restore(title, () => storage.write('unarchivePage', userId, page.id), done)}
      />
    </li>
  );
}

function NoteItem({ note, today }: { note: ArchivedNote; today: Date }) {
  const userId = useAuth().user?.id ?? '';
  const storage = useStorage();
  const { busy, restore } = useRestore();
  const title = titled(note.title, 'Untitled note');
  const deck = note.deck ? titled(note.deck.title, 'Untitled deck') : 'Ungrouped';
  const done = note.deck?.archived
    ? `${title} restored to ${deck}. It won’t come up in revision while ${deck} is archived.`
    : `${title} restored to ${deck}.`;
  return (
    <li className="archive-row">
      <span aria-hidden="true" className="archive-note-swatch" style={colour(note.deck?.color)} />
      <Link to={`/notes/${note.id}`} className="archive-item-text">
        <span className="archive-item-title">{title}</span>
        <span className="archive-item-meta">
          {deck} · {archivedOn(note.archivedAt, today)}
        </span>
      </Link>
      <RestoreButton
        title={title}
        busy={busy}
        size="sm"
        onClick={() => void restore(title, () => storage.write('unarchiveNotes', userId, [note.id]), done)}
      />
    </li>
  );
}

function DeleteDeck({ deckId, title, notes, onClose }: { deckId: string; title: string; notes: number; onClose: () => void }) {
  const userId = useAuth().user?.id ?? '';
  const storage = useStorage();
  const toast = useToast();
  const [choice, setChoice] = useState<DeckNotes>('keep');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const dropping = choice === 'delete' && notes > 0;

  const remove = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const count = await storage.write('removeDeck', userId, deckId, dropping ? 'delete' : 'keep');
      toast.show({
        title: dropping
          ? `${title} and its ${plural(count, 'note')} deleted.`
          : count > 0
            ? `${title} deleted. Its ${plural(count, 'note')} ${count === 1 ? 'is' : 'are'} in Ungrouped.`
            : `${title} deleted.`,
      });
      onClose();
    } catch {
      setFailed(true);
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
      title={`Delete ${title} for good?`}
      description={notes > 0 ? `What happens to its ${plural(notes, 'note')}?` : 'It has no notes.'}
      actions={
        <>
          <AlertDialogClose disabled={busy}>Cancel</AlertDialogClose>
          <Button variant="danger" size="lg" disabled={busy} onClick={() => void remove()}>
            {dropping ? 'Delete deck and notes' : 'Delete deck'}
          </Button>
        </>
      }
    >
      {failed && (
        <p role="alert" className="archive-error">
          Memory Lab couldn’t delete {title}. Nothing was changed. Try again.
        </p>
      )}
      {notes > 0 && (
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
          value={choice}
          disabled={busy}
          onValueChange={(next) => {
            if (!sending.current) setChoice(next);
          }}
        />
      )}
    </AlertDialog>
  );
}

function RestoreIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.7" />
      <path d="M4 4v4h4" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}
