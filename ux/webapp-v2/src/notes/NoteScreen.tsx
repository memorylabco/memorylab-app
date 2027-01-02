import { noteTitle } from '@memorylab/core';
import { askable } from '@memorylab/core/rewrite';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { Menu, MenuCheckboxItem, MenuItem, MenuSeparator } from '../components/Menu';
import { useToast } from '../components/Toast';
import { Gone } from '../components/Gone';
import { focusNow } from '../editor/focusNow';
import { ImagesLeftOut } from '../editor/imagesLeftOut';
import { NoteLinkEditing } from '../editor/noteLinkEditing';
import { NoteLinkTrigger, startNoteLink } from '../editor/noteLinkTrigger';
import { noteExtensions, showNoteMarkdown, writeNoteMarkdown } from '../editor/noteMarkdown';
import { changeTable, insertTable } from '../editor/table';
import type { TableCommand } from '../editor/tableTools';
import { useAi } from '../ai/useAi';
import { useOnline } from '../frame/frameData';
import { isOpenAgain, useScreenLocation, useSettingsOpen } from '../frame/screenLocation';
import { useScreenTitle } from '../frame/screenTitle';
import { shortcutKeyLabel } from '../frame/shortcuts';
import { LinkPicker } from '../linkPicker/LinkPicker';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { useTextOnScreen } from '../studyAi/onScreen';
import { insertNoteLink } from '../suggestions/relatedNotes';
import { useNoteSuggestions } from '../suggestions/useNoteSuggestions';
import { askAboutSelection, AskSelection } from '../writingAssist/askSelection';
import { WritingAssist } from '../writingAssist/WritingAssist';
import { ArchivedNotice } from './ArchivedNotice';
import { ConflictNotice } from './ConflictNotice';
import { belowHeldTop, HeldTop } from './HeldTop';
import { MergeOffer } from './MergeOffer';
import { NoteDetails } from './details/NoteDetails';
import { NoteOptions, RevisionState } from './NoteOptions';
import { QuizMe } from './details/QuizMe';
import { AfterDrafts, type AdoptedDraft } from './drafts';
import { isToWrite } from './newNote';
import { TitleField } from './TitleField';
import { AskAiIcon, BoldIcon, BulletListIcon, CodeIcon, ItalicIcon, MoreToolsIcon, NoteLinkIcon, NumberedListIcon, TableIcon } from './toolbarIcons';
import { useNoteSaver, type NoteText, type SaveStatus } from './useNoteSaver';
import './NoteScreen.css';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

type Session = { key: string; id: string; isNew: boolean; locationKey: string; deckId?: string };

const begin = (noteId: string | undefined, locationKey: string, deckId: string | null): Session =>
  noteId
    ? { key: `${noteId} ${locationKey}`, id: noteId, isNew: false, locationKey }
    : { key: `new-${locationKey}`, id: crypto.randomUUID(), isNew: true, locationKey, ...(deckId ? { deckId } : {}) };

// A new note keeps its editor when it moves to its own address, and each visit to /notes/new starts another.
function useSession(): Session {
  const { noteId } = useParams();
  const { key: locationKey, state } = useScreenLocation();
  const [search] = useSearchParams();
  const deckId = search.get('deck');
  const [session, setSession] = useState(() => begin(noteId, locationKey, deckId));
  const sameVisit = session.locationKey === locationKey;
  const current = noteId ? session.id === noteId && (sameVisit || !isOpenAgain(state)) : session.isNew && sameVisit;
  if (current) return session;
  const next = begin(noteId, locationKey, deckId);
  setSession(next);
  return next;
}

/**
 * `/notes/new` and `/notes/:noteId`: a note's title and text, saved as you write. `/notes/new?deck=` starts a note in
 * a deck.
 */
export function NoteScreen() {
  const { user } = useAuth();
  const session = useSession();
  const { state } = useScreenLocation();
  if (!user) return null;
  return session.isNew ? (
    <NoteForm key={session.key} userId={user.id} id={session.id} isNew deckId={session.deckId} initial={{ title: '', content: '' }} />
  ) : (
    <AfterDrafts key={session.key} userId={user.id} noteId={session.id}>
      {(adopted) => <SavedNote userId={user.id} id={session.id} adopted={adopted} toWrite={isToWrite(state)} />}
    </AfterDrafts>
  );
}

/** Saves the editor's edits now, and resolves with the status once storage has answered. */
export type Flush = () => Promise<SaveStatus>;

/** A saved note's title and text without its details, for a panel over another screen, which `flush` saves. */
export function NoteTextEditor({
  userId,
  id,
  flush,
  readOnly,
}: {
  userId: string;
  id: string;
  flush: RefObject<Flush | null>;
  readOnly: boolean;
}) {
  return (
    <AfterDrafts userId={userId} noteId={id}>
      {(adopted) => <SavedNote userId={userId} id={id} adopted={adopted} flush={flush} readOnly={readOnly} />}
    </AfterDrafts>
  );
}

function SavedNote({
  userId,
  id,
  adopted,
  toWrite,
  flush,
  readOnly,
}: {
  userId: string;
  id: string;
  adopted: AdoptedDraft | undefined;
  toWrite?: boolean;
  flush?: RefObject<Flush | null>;
  readOnly?: boolean;
}) {
  const { data: note, error } = useQuery('getDocument', userId, id);
  const { data: mergedInto } = useQuery('noteMergedInto', userId, id);
  // Read last, as reads are answered in order: a tab from before an update can hold the database, and refuses this one.
  const { data: state, error: stateError } = useQuery('noteState', userId, id);
  // The form opens with the note as first read, or with a draft it takes up, and then follows the note itself.
  const [initial, setInitial] = useState<NoteText | null>(null);
  if (!initial && note) {
    setInitial(adopted?.draft.text ?? { title: text(note.title), content: text(note.content) });
  }
  if (initial) return <NoteForm userId={userId} id={id} isNew={false} initial={initial} adopted={adopted} toWrite={toWrite} flush={flush} readOnly={readOnly} />;
  // A link can still name a note merged since into another.
  if (!flush && mergedInto) return <OpenInstead id={mergedInto} />;
  if (!flush && (state === 'deleted' || state === 'missing')) return <Gone what="note" deleted={state === 'deleted'} />;
  if (error || (stateError && !note)) return <p className="note-missing">This note couldn’t be opened.</p>;
  return null;
}

/** Opens another note in this one's place. That closes Settings if it's open over it, so it waits. */
function OpenInstead({ id }: { id: string }) {
  return useSettingsOpen() ? null : <Navigate to={`/notes/${id}`} replace />;
}

const contextOf = ({ title, content }: NoteText) => [title.trim(), content].filter(Boolean).join('\n\n');

export const statusLabel = (status: SaveStatus, online: boolean) => {
  switch (status) {
    case 'new':
      return '';
    case 'unsaved':
      return 'Saving…';
    case 'failed':
      return 'Not saved yet';
    case 'conflict':
      return 'Not saved';
    case 'saved':
      return online ? 'Saved' : 'Saved on this device';
  }
};

function NoteForm({
  userId,
  id,
  isNew,
  deckId,
  initial,
  adopted,
  toWrite = false,
  flush,
  readOnly = false,
}: {
  userId: string;
  id: string;
  isNew: boolean;
  /** The deck a new note is created in. */
  deckId?: string;
  initial: NoteText;
  adopted?: AdoptedDraft;
  /** Opens with the cursor in the text, while there is none. */
  toWrite?: boolean;
  /** Set when the form is embedded in another screen, which shows no details and saves through it. */
  flush?: RefObject<Flush | null>;
  /** Stops the note's text taking edits; the embedding screen disables the title and toolbar. */
  readOnly?: boolean;
}) {
  const storage = useStorage();
  const navigate = useNavigate();
  const online = useOnline();
  const toast = useToast();
  const [isBegun] = useState(() => !isNew && initial.content.trim() === '');
  const [title, setTitle] = useState(initial.title);
  const [revisionFailed, setRevisionFailed] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const titleRef = useRef(title);
  const editorRef = useRef<Editor | null>(null);
  const { data: note } = useQuery('getDocument', userId, id);
  const named = title.trim() || (note ? 'Untitled note' : 'New note');
  useScreenTitle(flush ? undefined : named);
  const [read] = useState(
    () => () => ({ title: titleRef.current, content: editorRef.current ? writeNoteMarkdown(editorRef.current) : initial.content }),
  );
  useTextOnScreen(id, read);
  const suggestions = useNoteSuggestions({
    userId,
    id,
    isNew,
    isBegun,
    note,
    read,
    onLink: (linked) => editorRef.current && insertNoteLink(editorRef.current, linked),
  });

  const { data: mergedInto } = useQuery('noteMergedInto', userId, id);
  // An embedding screen keeps its own place, and its panel shows what storage holds.
  const mergedAway = flush ? undefined : mergedInto;
  const { status, changed, conflict, dropped, keepMine, takeOther, flush: save, discard } = useNoteSaver({
    storage,
    userId,
    id,
    isNew,
    read,
    // Formatting alone, such as an empty heading, writes markdown but no text.
    hasText: () => titleRef.current.trim() !== '' || (editorRef.current?.state.doc.textContent.trim() ?? '') !== '',
    onCreated: () => navigate(`/notes/${id}`, { replace: true }),
    stored: note && { title: text(note.title), content: text(note.content) },
    load: (next) => {
      titleRef.current = next.title;
      setTitle(next.title);
      if (editorRef.current) showNoteMarkdown(editorRef.current, next.content);
      suggestions.changed();
    },
    adopted,
    deckId,
  });

  const editor = useEditor({
    extensions: noteExtensions({
      editing: [
        NoteLinkEditing.configure({ onOpen: (noteId) => noteId && navigate(`/notes/${noteId}`) }),
        NoteLinkTrigger,
        AskSelection,
        ImagesLeftOut.configure({ onLeftOut: (message) => toast.show({ title: message }) }),
        Placeholder.configure({ placeholder: 'Write your note' }),
      ],
    }),
    content: initial.content,
    contentType: 'markdown',
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': 'Note', 'aria-multiline': 'true', class: 'note-body' },
      scrollThreshold: belowHeldTop,
      scrollMargin: belowHeldTop,
    },
    onUpdate: ({ transaction }) => {
      // TipTap adds a paragraph after a last list or block on any transaction, even one that only places the caret.
      if (!transaction.docChanged) return;
      changed();
      suggestions.changed();
    },
  });
  editorRef.current = editor;
  if (flush) flush.current = save;
  useLayoutEffect(() => {
    if (toWrite && editor.isEmpty) editor.view.focus();
  }, [editor, toWrite]);
  // Not an edit, so it mustn't count as one.
  useEffect(() => editor.setEditable(!readOnly && !mergedAway, false), [editor, readOnly, mergedAway]);
  // Edits the merge didn't take can only be copied: storage no longer holds the note.
  const copyOnly = mergedAway !== undefined && (dropped || status !== 'saved');
  const archived = !flush && note?.contentType === 'note' && note.isArchived === true;
  // The options menu restores it too, and a failure said before is then over.
  if (!archived && restoreFailed) setRestoreFailed(false);

  return (
    <div className={flush ? 'note-embedded' : 'note-screen'}>
      <div className="note-column">
        {!flush && <h1 className="ml-visually-hidden">{named}</h1>}
        <HeldTop
          editor={editor}
          notice={
            mergedAway ? (
              <MergedAway userId={userId} into={mergedAway} unsaved={copyOnly} />
            ) : (
              conflict && <ConflictNotice other={conflict} onKeepMine={keepMine} onTakeOther={takeOther} />
            )
          }
        >
          <div className="note-tools">
            <Toolbar editor={editor} onLinkNote={() => startNoteLink(editor)} disabled={mergedAway !== undefined} />
            <div className="note-tools-end">
              <span className="note-status" role="status">
                {copyOnly ? 'Not saved' : statusLabel(status, online)}
              </span>
              <div className="note-actions">
                {!flush && !mergedAway && <QuizMe scope={note ? { kind: 'note', noteId: id } : undefined} />}
                {!flush && !mergedAway && note?.contentType === 'note' && (
                  <NoteOptions
                    userId={userId}
                    note={note}
                    title={() => titleRef.current}
                    save={save}
                    discard={discard}
                    onFailed={setRevisionFailed}
                  />
                )}
              </div>
            </div>
          </div>
        </HeldTop>
        {!flush && note && <RevisionState note={note} failed={revisionFailed} />}
        {archived && (
          <ArchivedNotice
            onRestore={() => {
              setRestoreFailed(false);
              storage.write('unarchiveNotes', userId, [id]).catch(() => setRestoreFailed(true));
            }}
          >
            This note is archived. It doesn’t come up for revision until it’s restored.
          </ArchivedNotice>
        )}
        {restoreFailed && (
          <p role="alert" className="note-revision-failed">
            Couldn’t restore the note. Try again.
          </p>
        )}
        {!flush && !mergedAway && <MergeOffer userId={userId} id={id} save={save} />}
        <article className="note-sheet">
          <TitleField
            label="Title"
            placeholder="Title"
            value={title}
            onChange={(next) => {
              titleRef.current = next;
              setTitle(next);
              changed();
              suggestions.changed();
            }}
            editor={editor}
            autoFocus={isNew}
            readOnly={mergedAway !== undefined}
          />
          <EditorContent editor={editor} data-kept-text />
          <LinkPicker editor={editor} userId={userId} noteId={id} title={() => titleRef.current} />
          <WritingAssist editor={editor} context={() => contextOf(read())} readOnly={readOnly || mergedAway !== undefined} />
        </article>
      </div>
      {!flush && <NoteDetails userId={userId} id={id} isNew={isNew} deckId={deckId} suggestions={suggestions.panel} />}
    </div>
  );
}

/**
 * Opens the note this one was merged into, unless the editor holds changes the merge didn't take, which stay on screen
 * to copy.
 */
function MergedAway({ userId, into, unsaved }: { userId: string; into: string; unsaved: boolean }) {
  const { data: kept } = useQuery('getDocument', userId, into);
  if (!unsaved) return <OpenInstead id={into} />;
  if (!kept) return null;
  const title = noteTitle(kept);
  return (
    <div className="note-conflict">
      <p role="alert">This note was merged into {title}, without the changes you made here since. Copy what you need into it.</p>
      <div className="note-conflict-actions">
        <Link to={`/notes/${into}`} replace className="note-linked">
          Open {title}
        </Link>
      </div>
    </div>
  );
}

/** The editor's formatting buttons, and Link a note given `onLinkNote`. */
export function Toolbar({ editor, onLinkNote, disabled = false }: { editor: Editor; onLinkNote?: () => void; disabled?: boolean }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      heading: current.isActive('heading'),
      bulletList: current.isActive('bulletList'),
      orderedList: current.isActive('orderedList'),
      codeBlock: current.isActive('codeBlock'),
      table: current.isActive('table'),
    }),
  });
  type Command = (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>;
  const command = (run: Command) => () => run(focusNow(editor)).run();
  const fromMenu = (run: Command) => thenWrite(editor, () => run(editor.chain()).run());
  const toggleNumbered: Command = (chain) => chain.toggleOrderedList();
  const toggleCode: Command = (chain) => chain.toggleCodeBlock();

  const tool = (label: string, pressed: boolean, onClick: () => void, icon: ReactNode) => (
    <button type="button" className="note-tool" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  );

  return (
    <div role="toolbar" aria-label="Formatting" className="note-toolbar">
      {tool('Bold', active.bold, command((chain) => chain.toggleBold()), <BoldIcon />)}
      {tool('Italic', active.italic, command((chain) => chain.toggleItalic()), <ItalicIcon />)}
      {tool('Heading', active.heading, command((chain) => chain.toggleHeading({ level: 2 })), <span className="note-tool-letter">H</span>)}
      <span className="note-toolbar-divider" aria-hidden="true" />
      {tool('Bulleted list', active.bulletList, command((chain) => chain.toggleBulletList()), <BulletListIcon />)}
      <span className="note-toolbar-foldable">
        {tool('Numbered list', active.orderedList, command(toggleNumbered), <NumberedListIcon />)}
        {tool('Code', active.codeBlock, command(toggleCode), <CodeIcon />)}
        {active.table ? (
          <Menu
            align="start"
            trigger={
              <button type="button" className="note-tool" aria-label="Table" title="Table" disabled={disabled}>
                <TableIcon />
              </button>
            }
          >
            <TableItems editor={editor} />
          </Menu>
        ) : (
          <button
            type="button"
            className="note-tool"
            aria-label="Insert table"
            title="Insert table"
            disabled={disabled}
            onClick={() => {
              focusNow(editor).run();
              insertTable(editor);
            }}
          >
            <TableIcon />
          </button>
        )}
      </span>
      <Menu
        align="start"
        trigger={
          <button
            type="button"
            className="note-tool note-toolbar-more"
            aria-label="More formatting"
            title="More formatting"
            data-active={active.orderedList || active.codeBlock || active.table || undefined}
            disabled={disabled}
          >
            <MoreToolsIcon />
          </button>
        }
      >
        <MenuCheckboxItem icon={<NumberedListIcon />} checked={active.orderedList} onClick={fromMenu(toggleNumbered)}>
          Numbered list
        </MenuCheckboxItem>
        <MenuCheckboxItem icon={<CodeIcon />} checked={active.codeBlock} onClick={fromMenu(toggleCode)}>
          Code
        </MenuCheckboxItem>
        {active.table ? (
          <>
            <MenuSeparator />
            <TableItems editor={editor} />
          </>
        ) : (
          <MenuItem icon={<TableIcon />} onClick={thenWrite(editor, () => insertTable(editor))}>
            Insert table
          </MenuItem>
        )}
      </Menu>
      {onLinkNote && (
        <>
          <span className="note-toolbar-divider" aria-hidden="true" />
          <button type="button" className="note-tool" aria-label="Link a note" title="Link a note" disabled={disabled} onClick={onLinkNote}>
            <NoteLinkIcon />
          </button>
        </>
      )}
      {editor.storage.askSelection && (
        <>
          {!onLinkNote && <span className="note-toolbar-divider" aria-hidden="true" />}
          <AskAiTool editor={editor} disabled={disabled} />
        </>
      )}
    </div>
  );
}

const tableItems: [label: string, command: TableCommand][] = [
  ['Add row above', 'addRowBefore'],
  ['Add row below', 'addRowAfter'],
  ['Add column left', 'addColumnBefore'],
  ['Add column right', 'addColumnAfter'],
];

const tableDeletes: [label: string, command: TableCommand][] = [
  ['Delete row', 'deleteRow'],
  ['Delete column', 'deleteColumn'],
  ['Delete table', 'deleteTable'],
];

/** Runs a menu's command, then puts the focus in the note, once the menu has given it back to its button. */
const thenWrite = (editor: Editor, run: () => unknown) => () =>
  void Promise.resolve(run()).then(() => setTimeout(() => !editor.isDestroyed && focusNow(editor).run()));

/** What the table the caret is in can be asked to do. */
function TableItems({ editor }: { editor: Editor }) {
  const items = (entries: typeof tableItems, danger = false) =>
    entries.map(([label, command]) => (
      <MenuItem key={command} danger={danger} onClick={thenWrite(editor, () => changeTable(editor, command))}>
        {label}
      </MenuItem>
    ));
  return (
    <>
      {items(tableItems)}
      <MenuSeparator />
      {items(tableDeletes, true)}
    </>
  );
}

/** Opens the prompt ⌘J opens, on the selected text. */
function AskAiTool({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  // With AI off, the prompt says so.
  const online = useAi() !== 'offline';
  const selected = useEditorState({ editor, selector: ({ editor: current }) => askable(current.state) !== null });
  const key = shortcutKeyLabel();
  const shortcut = key === '⌘' ? '⌘J' : `${key} J`;
  const why = !online ? 'Ask AI needs a connection' : !selected ? 'Select some text first' : `Ask AI (${shortcut})`;
  return (
    <button
      type="button"
      className="note-tool note-tool-ask"
      aria-label="Ask AI"
      title={why}
      disabled={disabled || !online || !selected}
      onClick={() => askAboutSelection(editor)}
    >
      <AskAiIcon />
      <kbd className="note-tool-key" aria-hidden="true">
        {shortcut}
      </kbd>
    </button>
  );
}
