import { aiClient } from '@memorylab/agent/ai';
import { deckColor, type ContentDocument, type RelatedNoteMatch } from '@memorylab/core';
import { useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { PlusIcon } from '../components/icons';
import { useToast } from '../components/Toast';
import { linkQuery, linkTo, type LinkQuery } from '../editor/noteLinkTrigger';
import { writeNoteMarkdown } from '../editor/noteMarkdown';
import { useOnline } from '../frame/frameData';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { fold, noteTitle, relatedByMeaning, saysEnough, titleMatches } from './notes';
import './LinkPicker.css';

const TITLE_MATCHES = 5;
const RELATED = 3;
const GAP = 8;
const MARGIN = 16;
const MAX_HEIGHT = 480;

type Related = Promise<RelatedNoteMatch[]>;

export type LinkPickerProps = {
  editor: Editor;
  userId: string;
  /** The note being written, which is never offered. */
  noteId: string;
  title: () => string;
};

const sameQuery = (a: LinkQuery | null, b: LinkQuery | null) => a?.from === b?.from && a?.to === b?.to && a?.query === b?.query;

/** The `[[` picker, open while the editor has the caret just after a `[[` typed in it. */
export function LinkPicker(props: LinkPickerProps) {
  const query = useEditorState({
    editor: props.editor,
    selector: ({ editor }) => (editor.isFocused ? linkQuery(editor.state) : null),
    equalityFn: sameQuery,
  });
  // Kept while the note is open, so the picker asks about the same text once.
  const asked = useRef(new Map<string, Related>());
  return query ? <Picker {...props} query={query} asked={asked.current} /> : null;
}

type Entry =
  | { kind: 'note'; key: string; note: ContentDocument; detail: string; color: string | undefined }
  | { kind: 'create'; key: string; title: string };

function useRelated(
  { editor, userId, noteId, title, query, asked }: LinkPickerProps & { query: LinkQuery; asked: Map<string, Related> },
  others: ContentDocument[] | undefined,
): 'offline' | 'asking' | RelatedNoteMatch[] {
  const { user } = useAuth();
  const online = useOnline();
  const [found, setFound] = useState<{ key: string; matches: RelatedNoteMatch[] }>();
  // The note as it was when the picker opened, without the `[[` being typed.
  const [note] = useState(() => ({
    title: title(),
    content: writeNoteMarkdown(editor, editor.state.tr.delete(query.from, query.to).doc.toJSON()),
  }));
  const key = `${note.title}\n${note.content}`;
  const allowed = online && !!user && user.id === userId && !!others && saysEnough(note);

  const latest = useRef({ others, user });
  latest.current = { others, user };

  useEffect(() => {
    const { others: pool, user: asker } = latest.current;
    if (!allowed || !pool || !asker) return;
    let current = true;
    let asking = asked.get(key);
    if (!asking) {
      asking = relatedByMeaning(aiClient(authorisedFetch(contentApiUrl, asker.idToken)), note, pool);
      asked.set(key, asking);
      asking.catch(() => asked.delete(key));
    }
    asking.then(
      (matches) => current && setFound({ key, matches }),
      () => current && setFound({ key, matches: [] }),
    );
    return () => {
      current = false;
    };
  }, [allowed, asked, key, note]);

  if (!online) return 'offline';
  if (!allowed) return [];
  return found?.key === key ? found.matches : 'asking';
}

function Highlighted({ title, query }: { title: string; query: string }) {
  const wanted = fold(query.trim());
  const folded = fold(title);
  const at = wanted ? folded.indexOf(wanted) : -1;
  // Folding can change a title's length, and then the match can't be shown in place.
  if (at < 0 || folded.length !== title.length) return <>{title}</>;
  return (
    <>
      {title.slice(0, at)}
      <mark>{title.slice(at, at + wanted.length)}</mark>
      {title.slice(at + wanted.length)}
    </>
  );
}

function Picker(props: LinkPickerProps & { query: LinkQuery; asked: Map<string, Related> }) {
  const { editor, userId, noteId, query } = props;
  const storage = useStorage();
  const toast = useToast();
  const id = useId();
  const { data: notes } = useQuery('allNotes', userId);
  const { data: decks } = useQuery('decks', userId);
  const others = useMemo(() => notes?.filter((note) => note.id !== noteId), [notes, noteId]);
  const related = useRelated(props, others);

  const deckOf = useMemo(() => new Map(decks?.map((deck) => [deck.id, deck])), [decks]);
  const deckDetail = (note: ContentDocument) => {
    const deck = typeof note.topicId === 'string' ? deckOf.get(note.topicId) : undefined;
    const title = deck && (typeof deck.title === 'string' && deck.title.trim() ? deck.title : 'Untitled deck');
    return { deck: title ?? 'Not in a deck', color: deck && deckColor(deck) };
  };
  const toEntry = (note: ContentDocument, why?: string): Entry => {
    const { deck, color } = deckDetail(note);
    return { kind: 'note', key: note.id, note, detail: why ? `${deck} · ${why}` : deck, color };
  };

  const typed = query.query.trim();
  const byTitle = others ? titleMatches(others, query.query, TITLE_MATCHES).map((note) => toEntry(note)) : [];
  const shown = new Set(byTitle.map((entry) => entry.key));
  const byId = new Map(others?.map((note) => [note.id, note]));
  const byMeaning = Array.isArray(related)
    ? related
        .filter((match) => byId.has(match.id) && !shown.has(match.id))
        .slice(0, RELATED)
        .map((match) => toEntry(byId.get(match.id)!, match.explanation))
    : [];
  const named = others?.some((note) => fold(noteTitle(note).trim()) === fold(typed));
  const create: Entry | undefined = others && typed && !named ? { kind: 'create', key: '\0create', title: typed } : undefined;
  const entries = [...byTitle, ...byMeaning, ...(create ? [create] : [])];

  const [picked, setPicked] = useState<{ query: string; key: string } | null>(null);
  const highlightedKey = picked?.query === query.query && entries.some((entry) => entry.key === picked.key) ? picked.key : entries[0]?.key;
  const optionId = (key: string) => `${id}-${entries.findIndex((entry) => entry.key === key)}`;

  function choose(entry: Entry) {
    if (entry.kind === 'note') {
      const title = typeof entry.note.title === 'string' ? entry.note.title : '';
      linked(noteTitle(entry.note), linkTo(editor, query, { id: entry.note.id, title }));
      return;
    }
    const created = crypto.randomUUID();
    const undo = linkTo(editor, query, { id: created, title: entry.title });
    void storage.write('createNote', userId, created, { title: entry.title, content: '', tags: [], topicId: null }).catch(() => {});
    linked(entry.title, () => {
      // Once its link can't be taken back, the note it names stays.
      if (undo()) void forgetCreated(created);
    });
  }

  function linked(title: string, undo: () => unknown) {
    toast.show({
      title: (
        <>
          Linked to <strong>{title}</strong>
        </>
      ),
      action: { label: 'Undo', onClick: undo },
    });
  }

  // A note the picker created goes again on Undo, unless it has been written in since.
  async function forgetCreated(createdId: string) {
    const note = await storage.read('getDocument', userId, createdId).catch(() => undefined);
    if (note && !note.content) await storage.write('deleteDocument', userId, createdId).catch(() => {});
  }

  const latest = useRef({ entries, highlightedKey, choose });
  latest.current = { entries, highlightedKey, choose };

  useEffect(() => {
    const trigger = editor.storage.noteLinkTrigger;
    const onKeyDown = (event: KeyboardEvent) => {
      const { entries: current, highlightedKey: key, choose: pick } = latest.current;
      const at = current.findIndex((entry) => entry.key === key);
      if (at < 0) return false;
      if (event.key === 'Enter') {
        pick(current[at]!);
        return true;
      }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setPicked({ query: query.query, key: current[(at + step + current.length) % current.length]!.key });
      return true;
    };
    trigger.onKeyDown = onKeyDown;
    return () => {
      if (trigger.onKeyDown === onKeyDown) trigger.onKeyDown = null;
    };
  }, [editor, query.query]);

  // The editor keeps the focus, and names the option its keys move to.
  useEffect(() => {
    const dom = editor.view.dom;
    dom.setAttribute('aria-controls', `${id}-list`);
    if (highlightedKey) dom.setAttribute('aria-activedescendant', optionId(highlightedKey));
    else dom.removeAttribute('aria-activedescendant');
    // jsdom has no scrollIntoView.
    if (highlightedKey) document.getElementById(optionId(highlightedKey))?.scrollIntoView?.({ block: 'nearest' });
    return () => {
      dom.removeAttribute('aria-controls');
      dom.removeAttribute('aria-activedescendant');
    };
  });

  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const measure = () => {
      let caret: { left: number; top: number; bottom: number };
      let start: { left: number; top: number };
      try {
        caret = editor.view.coordsAtPos(query.to);
        start = editor.view.coordsAtPos(query.from);
      } catch {
        return;
      }
      if (!popup.current || !list.current) return;
      // The height the picker would take with its list unscrolled.
      const height = popup.current.offsetHeight - list.current.clientHeight + list.current.scrollHeight;
      const width = popup.current.offsetWidth;
      const below = window.innerHeight - MARGIN - caret.bottom - GAP;
      const above = caret.top - GAP - MARGIN;
      // Below the caret where it fits, or else on the side with more room, its list scrolling.
      const onTop = height > below && above > below;
      const maxHeight = Math.min(MAX_HEIGHT, onTop ? above : below);
      const top = onTop ? caret.top - GAP - Math.min(height, maxHeight) : caret.bottom + GAP;
      // Lined up with the [[ while the query stays on its line.
      const anchor = start.top === caret.top ? start.left : caret.left;
      const left = Math.max(MARGIN, Math.min(anchor, window.innerWidth - MARGIN - width));
      setPlace((last) => (last.top === top && last.left === left && last.maxHeight === maxHeight ? last : { top, left, maxHeight }));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  });

  const option = (entry: Entry) => {
    const selected = entry.key === highlightedKey;
    const common = {
      id: optionId(entry.key),
      role: 'option',
      'aria-selected': selected,
      'data-highlighted': selected || undefined,
      onMouseMove: () => !selected && setPicked({ query: query.query, key: entry.key }),
      onClick: () => choose(entry),
    } as const;
    if (entry.kind === 'create') {
      const label = `Create note “${entry.title}”`;
      return (
        <div key={entry.key} {...common} aria-label={label} className="link-picker-option link-picker-create">
          <PlusIcon size={16} />
          {label}
        </div>
      );
    }
    const title = noteTitle(entry.note);
    return (
      <div key={entry.key} {...common} aria-label={title} aria-description={entry.detail} className="link-picker-option">
        <span className="link-picker-swatch" style={entry.color ? { backgroundColor: entry.color } : undefined} aria-hidden="true" />
        <span className="link-picker-text">
          <span className="link-picker-title">
            <Highlighted title={title} query={query.query} />
          </span>
          <span className="link-picker-detail">{entry.detail}</span>
        </span>
        {selected && <kbd className="link-picker-enter">↵</kbd>}
      </div>
    );
  };

  const group = (key: string, label: ReactNode, name: string, items: Entry[], note?: ReactNode) => (
    <div role="group" aria-label={name} className="link-picker-group" key={key}>
      <span className="link-picker-label" aria-hidden="true">
        {label}
      </span>
      {items.map(option)}
      {note && <span className="link-picker-note">{note}</span>}
    </div>
  );

  const relatedNote =
    related === 'offline' ? 'You’re offline, so AI suggestions are paused.' : related === 'asking' ? 'Finding related notes…' : undefined;

  return createPortal(
    // The editor keeps the focus while the picker is used with the mouse.
    <div ref={popup} className="link-picker" style={{ position: 'fixed', ...place }} onMouseDown={(event) => event.preventDefault()}>
      <div ref={list} id={`${id}-list`} role="listbox" aria-label="Link a note" className="link-picker-list">
        {byTitle.length > 0 && group('titles', typed ? 'Title matches' : 'Recent notes', typed ? 'Title matches' : 'Recent notes', byTitle)}
        {(byMeaning.length > 0 || relatedNote) &&
          group(
            'meaning',
            <>
              Related by meaning <span className="link-picker-ai">AI</span>
            </>,
            'Related by meaning',
            byMeaning,
            relatedNote,
          )}
        {create && option(create)}
      </div>
      <div className="link-picker-keys" aria-hidden="true">
        <span>
          <kbd>↑ ↓</kbd> move
        </span>
        <span>
          <kbd>↵</kbd> link
        </span>
        <span>
          <kbd>Esc</kbd> keep as text
        </span>
      </div>
    </div>,
    document.body,
  );
}
