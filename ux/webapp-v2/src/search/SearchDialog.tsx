import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { Combobox, type ComboboxGroup } from '../components/Combobox';
import { PageIcon, StudyAIIcon } from '../components/icons';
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

function AskRow({ question, online }: { question: string; online: boolean }) {
  return (
    <span className="search-result">
      <StudyAIIcon className="search-result-icon" />
      <span className="search-result-text">
        <span className="search-result-title">
          <span className="search-result-name">Ask Study AI about “{question}”</span>
        </span>
        {!online && <span className="search-result-detail">Study AI needs a connection</span>}
      </span>
    </span>
  );
}

type Ask = { kind: 'ask'; question: string };

type Row = SearchHit | Ask;

const group = (label: string, { total, hits }: SearchGroup): ComboboxGroup<Row>[] =>
  hits.length > 0 ? [{ label: `${label} · ${total.toLocaleString()}`, items: hits }] : [];

const groupsOf = (results: SearchResults | undefined) =>
  results ? [...group('Notes', results.notes), ...group('Decks', results.decks), ...group('Pages', results.pages)] : [];

const hitsIn = (results: SearchResults) => results.notes.total + results.decks.total + results.pages.total;

type SearchProps = {
  /** Whether Study AI can answer, which needs a connection. */
  studyAiOnline: boolean;
  onAskStudyAi: (question: string) => void;
};

function SearchBody({ onClose, studyAiOnline, onAskStudyAi }: SearchProps & { onClose: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  // Until the newest query's reply arrives, the last one's results stay, so the list doesn't flash empty.
  const { data, error } = useQuery('search', user?.id ?? '', query);
  const answered = data?.query ?? '';
  const question = query.trim();
  let status: string | undefined;
  if (error) status = 'Couldn’t search this device. Try again.';
  else if (data && answered.trim() && hitsIn(data) === 0) status = `Nothing matches “${answered.trim()}”`;
  const asks: ComboboxGroup<Row>[] = question ? [{ label: 'Ask', items: [{ kind: 'ask', question }] }] : [];

  const open = (row: Row) => {
    if (row.kind === 'ask') {
      if (!studyAiOnline) return;
      onClose();
      onAskStudyAi(row.question);
      return;
    }
    onClose();
    navigate(pathOf(row));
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
        groups={[...(error ? [] : groupsOf(data)), ...asks]}
        itemKey={(row) => (row.kind === 'ask' ? 'ask' : `${row.kind}:${row.id}`)}
        itemLabel={(row) => (row.kind === 'ask' ? `Ask Study AI about “${row.question}”` : row.title)}
        renderItem={(row) =>
          row.kind === 'ask' ? <AskRow question={row.question} online={studyAiOnline} /> : <Result hit={row} query={answered} />
        }
        itemHref={(row) => (row.kind === 'ask' ? undefined : pathOf(row))}
        itemDisabled={(row) => row.kind === 'ask' && !studyAiOnline}
        onChoose={open}
        status={status}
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

/** Searches the notes, decks and pages on this device, archived ones too, and opens the one chosen, or asks Study AI about the query. */
export function SearchDialog({
  open,
  onOpenChange,
  ...props
}: SearchProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="ml-dialog-backdrop" />
        <BaseDialog.Viewport className="ml-dialog-viewport">
          <BaseDialog.Popup className="ml-dialog search-dialog">
            <BaseDialog.Title className="ml-visually-hidden">Search</BaseDialog.Title>
            <SearchBody onClose={() => onOpenChange(false)} {...props} />
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
