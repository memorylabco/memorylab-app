import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { SearchIcon } from '../components/icons';
import { Tabs } from '../components/Tabs';
import { useVisit, useVisitState } from '../frame/visits';
import { plural } from '../home/homeData';
import { useToday } from '../revision/useToday';
import { useQuery } from '../storage/StorageProvider';
import { filterFrom, filterLabels, filters, notesView, previewOf, type Filter, type ListedNote } from './allNotesView';
import { markWidth } from './markWidth';
import { failures, SelectionBar, useActions } from './SelectionBar';
import { TagFilter } from './TagFilter';
import { useWindowedRows } from './useWindowedRows';
import './AllNotes.css';

const rowHeight = 64;

type Props = {
  /** Shown in an ungrouped note's Deck cell, in place of "Ungrouped", such as a deck the AI suggests. */
  deckSuggestion?: (note: ListedNote) => ReactNode;
  /** Said under the table about what `deckSuggestion` shows. */
  suggestionHint?: ReactNode;
  /** Beside the text filter, such as a way to manage tags. */
  headerActions?: ReactNode;
};

export function AllNotes(props: Props) {
  // A visit starts from its own answers, as the last one's are for another text.
  return <NotesOf key={useVisit()?.id} {...props} />;
}

function NotesOf({ deckSuggestion, suggestionHint, headerActions }: Props) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { today } = useToday();
  const [params, setParams] = useSearchParams();
  const filter = filterFrom(params.get('filter'));
  const tag = params.get('tag') || undefined;
  const [text, setText] = useVisitState('all-notes-text', '');
  const list = useQuery('notesList', userId);
  const typed = text.trim();
  const matching = useQuery('noteIdsMatching', userId, typed);
  // Read before any note is selected, so the actions on a selection are ready as soon as they show.
  const { data: decks } = useQuery('decks', userId);
  const { data: topics } = useQuery('topics', userId);
  const { data: knownTags } = useQuery('tags', userId);
  const matchingIds = useMemo(
    () => (typed && matching.data?.query ? new Set(matching.data.ids) : undefined),
    [typed, matching.data],
  );
  // Until the typed text's own answer arrives, the list shows an earlier one, which no action may act on.
  const filtered = !typed || (matching.data?.query === typed && !matching.error);
  // Going back with text typed, the list waits for its first answer rather than showing every note.
  const answered = !typed || matching.data !== undefined || matching.error !== undefined;
  const view = useMemo(
    () => (answered && list.data ? notesView(list.data, today, matchingIds, tag) : undefined),
    [answered, list.data, today, matchingIds, tag],
  );
  const shown = useMemo(() => view?.notes.filter((note) => note.in[filter]) ?? [], [view, filter]);

  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  // A note that leaves the list, by a write in any tab, leaves the selection.
  const selected = useMemo(() => shown.filter((note) => picked.has(note.id)).map((note) => note.id), [shown, picked]);
  const toggle = useCallback((id: string) => {
    setPicked((last) => {
      const next = new Set(last);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const clear = useCallback(() => setPicked(new Set()), []);
  const actions = useActions(clear);

  const setParam = (name: string, value: string | undefined) => {
    // Replacing the address with itself starts a new visit, without the text typed.
    if ((params.get(name) ?? undefined) === value) return;
    const next = new URLSearchParams(params);
    if (value === undefined) next.delete(name);
    else next.set(name, value);
    setParams(next, { replace: true });
  };
  const pick = (next: Filter) => setParam('filter', next === 'all' ? undefined : next);

  return (
    <div className="all-notes">
      {list.error && <ReadFailed error={list.error} stale={view !== undefined} />}
      {typed && matching.error && (
        <p role="alert" className="all-notes-error">
          Memory Lab couldn’t filter your notes. {matching.error.message}
        </p>
      )}
      <div className="all-notes-header">
        <div className="all-notes-heading">
          <h1>All notes</h1>
          <span className="all-notes-summary">
            {view && `${plural(view.total, 'note')} in ${plural(view.decks, 'deck')}`}
          </span>
        </div>
        {headerActions}
        <label className="all-notes-search">
          <SearchIcon size={16} />
          <span className="ml-visually-hidden">Filter notes</span>
          <input type="search" placeholder="Filter notes" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
      </div>
      {view && (
        <Tabs
          label="Filter notes"
          tabs={filters.map((value) => ({ value, label: filterLabels[value], count: view.counts[value] }))}
          value={filter}
          onValueChange={pick}
          beside={<TagFilter notes={list.data?.notes ?? []} tag={tag} onChange={(next) => setParam('tag', next)} />}
        >
          <div className="all-notes-panel">
            {(selected.length > 0 || actions.failed) && (
              <div ref={measureActions} className="all-notes-actions">
                {selected.length > 0 && (
                  <SelectionBar
                    userId={userId}
                    ids={selected}
                    decks={decks}
                    topics={topics}
                    knownTags={knownTags}
                    ready={filtered}
                    busy={actions.busy}
                    run={actions.run}
                    onClear={clear}
                  />
                )}
                {actions.failed && (
                  <p role="alert" className="all-notes-error">
                    {failures[actions.failed]} Nothing was changed. Try again.
                  </p>
                )}
              </div>
            )}
            <NotesTable
              notes={shown}
              empty={emptyMessage(filter, tag, typed ? matching.data?.query : undefined)}
              picked={picked}
              selectedCount={selected.length}
              toggle={toggle}
              setPicked={setPicked}
              deckSuggestion={deckSuggestion}
            />
            {suggestionHint && <span className="all-notes-hint">{suggestionHint}</span>}
          </div>
        </Tabs>
      )}
    </div>
  );
}

/** Gives the panel the height of the actions over it, which wrap in a narrow window. */
function measureActions(actions: HTMLDivElement | null) {
  const panel = actions?.parentElement;
  if (!actions || !panel || typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(() => panel.style.setProperty('--actions-height', `${actions.offsetHeight}px`));
  observer.observe(actions);
  return () => observer.disconnect();
}

function ReadFailed({ error, stale }: { error: Error; stale: boolean }) {
  return (
    <p role="alert" className="all-notes-error">
      {stale
        ? 'Memory Lab couldn’t read your notes again, so this list may be out of date.'
        : 'Memory Lab couldn’t read your notes.'}{' '}
      {error.message}
    </p>
  );
}

const emptyMessages: Record<Filter, string> = {
  all: 'No notes yet.',
  ungrouped: 'Every note is in a deck.',
  due: 'No notes are due today.',
  'no-cards': 'Every note has a card.',
};

function emptyMessage(filter: Filter, tag: string | undefined, query: string | undefined) {
  if (query) return tag ? `Nothing with #${tag} matches “${query}”` : `Nothing matches “${query}”`;
  return tag ? `No notes here have #${tag}.` : emptyMessages[filter];
}

function NotesTable({
  notes,
  empty,
  picked,
  selectedCount,
  toggle,
  setPicked,
  deckSuggestion,
}: {
  notes: ListedNote[];
  empty: string;
  picked: ReadonlySet<string>;
  selectedCount: number;
  toggle: (id: string) => void;
  setPicked: (next: ReadonlySet<string>) => void;
  deckSuggestion?: (note: ListedNote) => ReactNode;
}) {
  const [body, { start, end, rowHeight: drawnHeight }] = useWindowedRows(notes.length, rowHeight);
  const all = notes.length > 0 && selectedCount === notes.length;
  const selectAll = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = selectedCount > 0 && !all;
  }, [selectedCount, all]);

  return (
    <div ref={markWidth} className="all-notes-table-frame">
      <table className="all-notes-table" aria-label="Notes" aria-rowcount={Math.max(notes.length, 1) + 1}>
        <thead>
          <tr aria-rowindex={1}>
            <th scope="col" className="all-notes-check">
              <input
                ref={selectAll}
                type="checkbox"
                aria-label="Select all"
                checked={all}
                disabled={notes.length === 0}
                onChange={() => setPicked(all ? new Set() : new Set(notes.map((note) => note.id)))}
              />
            </th>
            <th scope="col" className="all-notes-note-heading">
              Note
            </th>
            <th scope="col" className="all-notes-deck-cell">
              Deck
            </th>
            <th scope="col" className="all-notes-kinds-heading">
              Cards
            </th>
            <th scope="col" className="all-notes-created">
              Created
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {notes.length === 0 && (
            <tr aria-rowindex={2}>
              <td colSpan={5} className="all-notes-empty">
                {empty}
              </td>
            </tr>
          )}
          {start > 0 && <Spacer height={start * drawnHeight} />}
          {notes.slice(start, end).map((note, at) => (
            <NoteRowView
              key={note.id}
              note={note}
              index={start + at}
              checked={picked.has(note.id)}
              toggle={toggle}
              suggestion={!note.deck ? deckSuggestion?.(note) : undefined}
            />
          ))}
          {end < notes.length && <Spacer height={(notes.length - end) * drawnHeight} />}
        </tbody>
      </table>
    </div>
  );
}

function Spacer({ height }: { height: number }) {
  return (
    <tr aria-hidden="true" className="all-notes-spacer" style={{ height }}>
      <td colSpan={5} />
    </tr>
  );
}

const NoteRowView = memo(function NoteRowView({
  note,
  index,
  checked,
  toggle,
  suggestion,
}: {
  note: ListedNote;
  index: number;
  checked: boolean;
  toggle: (id: string) => void;
  suggestion?: ReactNode;
}) {
  return (
    <tr data-row className="all-notes-row" data-selected={checked || undefined} aria-rowindex={index + 2}>
      <td className="all-notes-check">
        <input type="checkbox" aria-label={`Select ${note.title}`} checked={checked} onChange={() => toggle(note.id)} />
      </td>
      <td className="all-notes-note-cell">
        <Link to={`/notes/${encodeURIComponent(note.id)}`} className="all-notes-note">
          <span className="all-notes-title">{note.title}</span>
          <span className="all-notes-snippet">{previewOf(note.opening)}</span>
        </Link>
      </td>
      <td className="all-notes-deck-cell">
        {suggestion ??
          (note.deck ? (
            <span className="all-notes-deck">
              <span
                className="all-notes-swatch"
                style={note.deck.color ? { backgroundColor: note.deck.color } : undefined}
                aria-hidden="true"
              />
              {note.deck.title}
            </span>
          ) : (
            <span className="all-notes-ungrouped">Ungrouped</span>
          ))}
      </td>
      <td className="all-notes-kinds">{note.kinds}</td>
      <td className="all-notes-created">{note.created}</td>
    </tr>
  );
});
