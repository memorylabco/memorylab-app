import { useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Link } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { SearchIcon } from '../components/icons';
import { useToast } from '../components/Toast';
import { plural } from '../home/homeData';
import { folded } from '../notes/details/fields';
import { useQuery, useStorage } from '../storage/StorageProvider';
import type { ListedTag } from './listTags';
import type { TagChange } from './tagList';
import './ManageTags.css';

export function ManageTags() {
  // Escape takes back a rename or a question first, wherever focus is in the window, and closes the window only after.
  const escape = useRef<() => boolean>(() => false);
  return (
    <Dialog
      title="Tags"
      description="Renaming or deleting a tag changes it on every note."
      size="lg"
      onEscape={() => escape.current()}
      trigger={
        <button type="button" className="tags-open">
          <TagIcon />
          Manage tags
        </button>
      }
    >
      <TagManager escape={escape} />
    </Dialog>
  );
}

type Open = { kind: 'rename' | 'remove'; key: string; name: string };

const gone = (name: string) => `No note has #${name} any more, so nothing was changed.`;

function TagManager({ escape }: { escape: RefObject<() => boolean> }) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const storage = useStorage();
  const toast = useToast();
  const { data: tags, error } = useQuery('tagList', userId);
  const findId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  escape.current = () => {
    if (!open) return false;
    setOpen(null);
    return true;
  };

  const openTag = open && tags?.find((tag) => folded(tag.name) === open.key);
  // A write in another tab can take away the tag being renamed or removed; while ours runs, it is ours that does.
  if (open && tags && !openTag && !busy) {
    setOpen(null);
    setProblem(gone(open.name));
  }

  const start = (kind: Open['kind'], tag: ListedTag) => {
    setProblem(null);
    setOpen({ kind, key: folded(tag.name), name: tag.name });
  };

  const act = async (name: string, failure: string, write: () => Promise<TagChange>, done: (changed: string[]) => string) => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await write();
      setOpen(null);
      if (result.gone) setProblem(gone(name));
      else toast.show({ title: done(result.changed) });
    } catch {
      setProblem(`${failure} Nothing was changed. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  const rename = (tag: ListedTag, to: string, merging: boolean) =>
    act(
      tag.name,
      merging ? `Memory Lab couldn’t merge #${tag.name} into #${to}.` : `Memory Lab couldn’t rename #${tag.name}.`,
      () => storage.write('renameTag', userId, tag.name, to),
      () => (merging ? `#${tag.name} merged into #${to}.` : `#${tag.name} renamed to #${to}.`),
    );

  const remove = (tag: ListedTag) =>
    act(
      tag.name,
      `Memory Lab couldn’t remove #${tag.name}.`,
      () => storage.write('removeTag', userId, tag.name),
      (changed) => `#${tag.name} removed from ${plural(changed.length, 'note')}.`,
    );

  const typed = folded(query.trim());
  const shown = tags?.filter((tag) => folded(tag.name).includes(typed));

  return (
    <div className="tags">
      {error && (
        <p role="alert" className="tags-problem">
          Memory Lab couldn’t read your tags. {error.message}
        </p>
      )}
      {problem && (
        <p role="alert" className="tags-problem">
          {problem}
        </p>
      )}
      <div className="tags-find">
        <SearchIcon size={16} />
        <label className="ml-visually-hidden" htmlFor={findId}>
          Find a tag
        </label>
        <input id={findId} type="search" placeholder="Find a tag" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} />
        {shown && <span className="tags-find-count">{plural(shown.length, 'tag')}</span>}
      </div>
      {shown && (
        <ul aria-label="Tags" className="tags-list">
          {shown.length === 0 && <li className="tags-empty">{tags!.length === 0 ? 'No tags yet.' : 'No tags match.'}</li>}
          {shown.map((tag) => {
            const kind = openTag === tag ? open!.kind : undefined;
            return (
              <li key={folded(tag.name)} className="tags-row" data-open={kind !== undefined || undefined}>
                {kind === 'rename' ? (
                  <RenameForm key="rename" tag={tag} tags={tags!} busy={busy} onCancel={() => setOpen(null)} onRename={rename} />
                ) : kind === 'remove' ? (
                  // Its own key, so its buttons are new ones and Cancel takes the focus.
                  <div key="remove" className="tags-confirm">
                    <span className="tags-confirm-text">
                      Remove <strong>#{tag.name}</strong> from {plural(tag.notes, 'note')}? The notes stay.
                    </span>
                    <Button autoFocus onClick={() => setOpen(null)}>
                      Cancel
                    </Button>
                    <Button variant="danger" disabled={busy} onClick={() => void remove(tag)}>
                      Remove tag
                    </Button>
                  </div>
                ) : (
                  <div key="plain" className="tags-plain">
                    <span className="tags-row-label">
                      <span className="tags-row-name">{`#${tag.name}`}</span>
                      <TagCount tag={tag} />
                    </span>
                    <Button size="sm" aria-label={`Rename tag ${tag.name}`} disabled={busy} onClick={() => start('rename', tag)}>
                      Rename
                    </Button>
                    <Button
                      size="sm"
                      iconOnly
                      className="tags-delete"
                      aria-label={`Delete tag ${tag.name}`}
                      disabled={busy}
                      onClick={() => start('remove', tag)}
                    >
                      <TrashIcon />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** How many notes have the tag, linking to them in All notes, which leaves out the archived ones. */
function TagCount({ tag }: { tag: ListedTag }) {
  const listed = tag.notes - tag.archived;
  const count = plural(listed, 'note');
  return (
    <span className="tags-row-count">
      {listed > 0 && (
        <Link to={`/notes?${new URLSearchParams({ tag: tag.name })}`} aria-label={`${count} with #${tag.name}`}>
          {count}
        </Link>
      )}
      {listed > 0 && tag.archived > 0 && ' · '}
      {tag.archived > 0 && `${tag.archived} archived`}
    </span>
  );
}

function RenameForm({
  tag,
  tags,
  busy,
  onCancel,
  onRename,
}: {
  tag: ListedTag;
  tags: ListedTag[];
  busy: boolean;
  onCancel: () => void;
  onRename: (tag: ListedTag, to: string, merging: boolean) => Promise<void>;
}) {
  const inputId = useId();
  const [typed, setTyped] = useState(tag.name);
  const to = typed.trim();
  const into = tags.find((other) => other !== tag && folded(other.name) === folded(to));
  const canSave = to !== '' && to !== tag.name && !busy;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave) void onRename(tag, to, into !== undefined);
  };

  return (
    <form className="tags-rename" onSubmit={submit}>
      <label className="tags-rename-label" htmlFor={inputId}>
        {`Rename #${tag.name}`}
      </label>
      <div className="tags-rename-row">
        <input id={inputId} value={typed} autoFocus onChange={(event) => setTyped(event.target.value)} />
        <Button size="lg" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="lg" variant="primary" disabled={!canSave}>
          {into ? 'Merge' : 'Save'}
        </Button>
      </div>
      {into && (
        <span className="tags-merge-hint">
          {`#${into.name} already exists. Saving merges ${tag.notes === 1 ? 'this note' : `these ${tag.notes} notes`} into it.`}
        </span>
      )}
    </form>
  );
}

function TagIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12V4h8l10 10-8 8z" />
      <path d="M7.5 7.5h.01" />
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
