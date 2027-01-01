import { memo, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { markWidth } from '../allNotes/markWidth';
import { useWindowedRows } from '../allNotes/useWindowedRows';
import { useAuth } from '../auth/AuthProvider';
import { Gone } from '../components/Gone';
import { PlusIcon, SearchIcon } from '../components/icons';
import { Tabs } from '../components/Tabs';
import { useScreenTitle } from '../frame/screenTitle';
import { useVisitState } from '../frame/visits';
import { NewNoteLink } from '../notes/NewNoteLink';
import { QuizMe } from '../notes/details/QuizMe';
import { useToday } from '../revision/useToday';
import { useQuery } from '../storage/StorageProvider';
import type { DeckContent, DeckNoteRow, DeckSearch } from './deckContent';
import { DeckOptions } from './DeckOptions';
import { cardCount, dueThisWeek, filterCounts, noteRow, shownRows, type Filter, type NoteRow } from './deckRows';
import './Deck.css';

// A row's height before one is drawn and measured; every row is one line of title and one of text.
const rowHeight = 65;

const deckTitle = (title: unknown) => (typeof title === 'string' && title.trim() ? title : 'Untitled deck');

/** `/decks/:deckId`: a deck's counts and a table of its notes. */
export function DeckScreen() {
  const { deckId = '' } = useParams();
  const userId = useAuth().user?.id ?? '';
  // A new deck starts with its own search, filter and rows shown.
  return <Deck key={deckId} userId={userId} deckId={deckId} />;
}

function Deck({ userId, deckId }: { userId: string; deckId: string }) {
  const { today } = useToday();
  const [search, setSearch] = useVisitState('deck-search', '');
  const [deleting, setDeleting] = useState(false);
  const query = useQuery('deckContent', userId, deckId, today);
  const searched = useQuery('deckSearch', userId, deckId, search);
  const lastOpen = useRef<OpenDeck | null>(null);
  const read = query.data;
  if (read && read.state !== 'missing' && read.state !== 'deleted') lastOpen.current = read;
  // Deleted here, the deck and its delete dialog stay until the screen leaves for All notes.
  const deck = deleting && read?.state === 'deleted' && lastOpen.current ? lastOpen.current : read;
  useScreenTitle(deck && ('title' in deck ? deckTitle(deck.title) : 'Deck'));

  if (!deck) return <div className="deck">{query.error && <ReadFailed error={query.error} stale={false} />}</div>;
  if (deck.state === 'missing' || deck.state === 'deleted') return <Gone what="deck" deleted={deck.state === 'deleted'} />;

  return (
    <div className="deck">
      {query.error && <ReadFailed error={query.error} stale />}
      <Header deckId={deckId} deck={deck} onDeleting={setDeleting} />
      <Counts deck={deck} />
      <Notes
        rows={deck.rows}
        archived={deck.state === 'archived'}
        search={search}
        onSearch={setSearch}
        searched={search.trim() ? (searched.data ?? null) : null}
        searchFailed={search.trim() ? searched.error : undefined}
      />
    </div>
  );
}

type OpenDeck = Extract<DeckContent, { rows: DeckNoteRow[] }>;

function ReadFailed({ error, stale }: { error: Error; stale: boolean }) {
  return (
    <p role="alert" className="deck-error">
      {stale ? 'This deck couldn’t be read again, so what it shows may be out of date.' : 'This deck couldn’t be read.'}{' '}
      {error.message}
    </p>
  );
}

function Header({ deckId, deck, onDeleting }: { deckId: string; deck: OpenDeck; onDeleting: (deleting: boolean) => void }) {
  const color = typeof deck.color === 'string' ? deck.color : undefined;
  const archived = deck.state === 'archived';
  const summary = {
    title: deckTitle(deck.title),
    color,
    topicId: deck.topicId,
    topicPath: deck.topicPath,
    archived,
    notes: deck.notes,
  };
  const overline = [deck.topicPath.join(' › '), archived && 'Archived'].filter(Boolean).join(' · ');
  return (
    <>
      <div className="deck-header">
        <span className="deck-swatch" style={color ? { background: color } : undefined} />
        <div className="deck-heading">
          {overline && <span className="deck-overline">{overline}</span>}
          <h1>{deckTitle(deck.title)}</h1>
        </div>
        <div className="deck-actions">
          <DeckOptions deckId={deckId} deck={summary} onDeleting={onDeleting} />
          <NewNoteLink deckId={deckId} className="deck-button">
            <PlusIcon size={16} />
            Note
          </NewNoteLink>
          <QuizMe className="deck-button" scope={{ kind: 'deck', deckId }} />
          {!archived && (
            <Link to={`/revision?deck=${encodeURIComponent(deckId)}`} className="deck-button deck-revise">
              {deck.dueToday > 0 ? `Revise · ${deck.dueToday} due` : 'Revise'}
            </Link>
          )}
        </div>
      </div>
      {archived && (
        <p className="deck-archived">This deck is archived. Its notes don’t come up for revision until it’s restored.</p>
      )}
    </>
  );
}

function Counts({ deck }: { deck: OpenDeck }) {
  const counts: [string, number][] = [
    ['Notes', deck.notes],
    ['Cards', cardCount(deck.rows)],
    ['Due today', deck.dueToday],
    ['Due this week', dueThisWeek(deck.rows)],
  ];
  return (
    <section aria-label="Counts">
      <dl className="deck-counts">
        {counts.map(([label, value]) => (
          <div key={label} className="deck-count">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const filterLabels: [Filter, string][] = [
  ['all', 'All'],
  ['due', 'Due'],
  ['cards', 'Has cards'],
  ['bare', 'No cards'],
];

const emptyMessages: Record<Exclude<Filter, 'all'>, string> = {
  due: 'No notes are due today.',
  cards: 'No notes have a card yet.',
  bare: 'Every note has a card.',
};

const noMatches: string[] = [];

function Notes({
  rows,
  archived,
  search,
  onSearch,
  searched,
  searchFailed,
}: {
  rows: DeckNoteRow[];
  archived: boolean;
  search: string;
  onSearch: (search: string) => void;
  /** The answer to the last search answered, or null with no search or before the first answer. */
  searched: DeckSearch | null;
  searchFailed: Error | undefined;
}) {
  const [filter, setFilter] = useVisitState<Filter>('deck-filter', 'all');
  // "Edited 2 h ago" counts from when the rows were read.
  const now = useMemo(() => new Date(), [rows]);
  const counts = useMemo(() => filterCounts(rows), [rows]);
  const matches = searchFailed ? noMatches : (searched?.ids ?? null);
  const shown = useMemo(() => shownRows(rows, filter, matches), [rows, filter, matches]);
  let empty = filter === 'all' ? undefined : emptyMessages[filter];
  if (searched) empty = `Nothing matches “${searched.search}”`;
  if (searchFailed) empty = undefined;

  const tabs = filterLabels.map(([value, label]) => ({ value, label, count: counts[value] }));
  const searchBox = (
    <label className="deck-search">
      <SearchIcon size={16} />
      <span className="ml-visually-hidden">Search this deck</span>
      <input type="search" placeholder="Search this deck" value={search} onChange={(event) => onSearch(event.target.value)} />
    </label>
  );

  return (
    <Tabs label="Filter notes" tabs={tabs} value={filter} onValueChange={setFilter} beside={searchBox}>
      {searchFailed && (
        <p role="alert" className="deck-error">
          This search couldn’t run. {searchFailed.message}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="deck-empty">No notes in this deck yet.</p>
      ) : (
        <>
          <NotesTable rows={shown} empty={empty} now={now} archived={archived} />
          <p className="deck-footer">
            {shown.length === rows.length
              ? `${rows.length} ${rows.length === 1 ? 'note' : 'notes'}`
              : `Showing ${shown.length} of ${rows.length} notes`}
          </p>
        </>
      )}
    </Tabs>
  );
}

function NotesTable({ rows, empty, now, archived }: { rows: DeckNoteRow[]; empty?: string; now: Date; archived: boolean }) {
  const [body, { start, end, rowHeight: drawnHeight }] = useWindowedRows(rows.length, rowHeight);
  const message = rows.length === 0 ? empty : undefined;
  return (
    <div ref={markWidth} className="deck-table-frame">
      <table className="deck-table" aria-label="Notes" aria-rowcount={rows.length + (message ? 2 : 1)}>
        <thead>
          <tr aria-rowindex={1}>
            <th scope="col" className="deck-note-heading">
              Note
            </th>
            <th scope="col" className="deck-column deck-kinds-heading">
              Cards
            </th>
            <th scope="col" className="deck-column deck-tags-heading">
              Tags
            </th>
            <th scope="col" className="deck-column">
              Next review
            </th>
            <th scope="col" className="deck-column deck-edited-heading">
              Edited
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {message && (
            <tr aria-rowindex={2}>
              <td colSpan={5} className="deck-none">
                {message}
              </td>
            </tr>
          )}
          {start > 0 && <Spacer height={start * drawnHeight} />}
          {rows.slice(start, end).map((row, at) => (
            <Row key={row.id} note={noteRow(row, now, archived)} index={start + at} />
          ))}
          {end < rows.length && <Spacer height={(rows.length - end) * drawnHeight} />}
        </tbody>
      </table>
    </div>
  );
}

function Spacer({ height }: { height: number }) {
  return (
    <tr aria-hidden="true" style={{ height }}>
      <td colSpan={5} />
    </tr>
  );
}

const sameRow = (a: { note: NoteRow; index: number }, b: { note: NoteRow; index: number }) =>
  a.index === b.index && (Object.keys(a.note) as (keyof NoteRow)[]).every((key) => a.note[key] === b.note[key]);

// Every write in any tab reads the deck again, so a row draws again only when what it shows changed.
const Row = memo(function Row({ note, index }: { note: NoteRow; index: number }) {
  const navigate = useNavigate();
  const to = `/notes/${encodeURIComponent(note.id)}`;
  return (
    <tr
      data-row
      aria-rowindex={index + 2}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) return;
        if (window.getSelection()?.toString()) return;
        navigate(to);
      }}
    >
      <td className="deck-note-cell">
        <div className="deck-note">
          <Link to={to} className="deck-note-title">
            {note.title}
          </Link>
          <span className="deck-note-snippet">{note.snippet}</span>
        </div>
      </td>
      <td className="deck-kinds">{note.kinds}</td>
      <td className="deck-muted deck-tags">{note.tags}</td>
      <td>{note.due ? <span className="deck-due">{note.next}</span> : <span className="deck-later">{note.next}</span>}</td>
      <td className="deck-muted deck-edited">{note.edited}</td>
    </tr>
  );
}, sameRow);
