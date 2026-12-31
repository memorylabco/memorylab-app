import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { Combobox, type ComboboxGroup } from '../components/Combobox';
import { PageIcon } from '../components/icons';
import { shortcutKeyLabel } from '../frame/shortcuts';
import { useQuery } from '../storage/StorageProvider';
import type { SearchGroup, SearchHit, SearchResults } from './searchContent';
import '../components/dialog.css';
import './Search.css';

const paths: Record<SearchHit['kind'], string> = { note: '/notes', deck: '/decks', page: '/pages' };

const pathOf = (hit: SearchHit) => `${paths[hit.kind]}/${encodeURIComponent(hit.id)}`;

/** The text with each place it holds the query marked, ignoring case. */
function Marked({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase();
  const lowered = text.toLowerCase();
  // Lowering some letters changes the length, and then the places found point elsewhere.
  if (!needle || lowered.length !== text.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lowered.indexOf(needle); at !== -1; at = lowered.indexOf(needle, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at}>{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

function Result({ hit, query }: { hit: SearchHit; query: string }) {
  const detail = [hit.context, hit.snippet].filter(Boolean);
  return (
    <span className="search-result">
      {hit.kind === 'page' ? (
        <PageIcon className="search-result-icon" />
      ) : (
        <span className="search-result-swatch" style={hit.color ? { background: hit.color } : undefined} aria-hidden="true" />
      )}
      <span className="search-result-text">
        <span className="search-result-title">
          <span className="search-result-name">
            <Marked text={hit.title} query={query} />
          </span>
          {hit.archived && <span className="search-result-archived">Archived</span>}
        </span>
        {detail.length > 0 && (
          <span className="search-result-detail">
            {hit.context}
            {detail.length === 2 && ' · '}
            {hit.snippet && <Marked text={hit.snippet} query={query} />}
          </span>
        )}
      </span>
    </span>
  );
}

const group = (label: string, { total, hits }: SearchGroup): ComboboxGroup<SearchHit>[] =>
  hits.length > 0 ? [{ label: `${label} · ${total.toLocaleString()}`, items: hits }] : [];

const groupsOf = (results: SearchResults | undefined) =>
  results ? [...group('Notes', results.notes), ...group('Decks', results.decks), ...group('Pages', results.pages)] : [];

function SearchBody({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  // Until the newest query's reply arrives, the last one's results stay, so the list doesn't flash empty.
  const { data, error } = useQuery('search', user?.id ?? '', query);
  const answered = data?.query ?? '';
  const empty = error ? 'Couldn’t search this device. Try again.' : answered.trim() && `Nothing matches “${answered.trim()}”`;

  const open = (hit: SearchHit) => {
    onClose();
    navigate(pathOf(hit));
  };

  return (
    <>
      <Combobox
        label="Search notes, decks and pages"
        placeholder="Search notes, decks and pages"
        inline
        autoFocus
        filter={null}
        query={query}
        onQueryChange={setQuery}
        groups={error ? [] : groupsOf(data)}
        itemKey={(hit) => `${hit.kind}:${hit.id}`}
        itemLabel={(hit) => hit.title}
        renderItem={(hit) => <Result hit={hit} query={answered} />}
        itemHref={pathOf}
        onChoose={open}
        empty={empty}
      />
      <kbd className="search-escape" aria-hidden="true">
        Esc
      </kbd>
      <div className="search-hints" aria-hidden="true">
        <span>
          <kbd>↑ ↓</kbd> to move
        </span>
        <span>
          <kbd>↵</kbd> to open
        </span>
        <span>
          <kbd>{shortcutKeyLabel()} ↵</kbd> to open in a new tab
        </span>
        <span>
          <kbd>Esc</kbd> to close
        </span>
      </div>
    </>
  );
}

/** Searches the notes, decks and pages on this device, archived ones too, and opens the one chosen. */
export function SearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="ml-dialog-backdrop" />
        <BaseDialog.Viewport className="ml-dialog-viewport">
          <BaseDialog.Popup className="ml-dialog search-dialog">
            <BaseDialog.Title className="ml-visually-hidden">Search</BaseDialog.Title>
            <SearchBody onClose={() => onOpenChange(false)} />
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
