import {
  months,
  pageContentOf,
  pageContentText,
  pagePlainText,
  pageTrail,
  pageTree,
  type ContentDocument,
  type PageNode,
} from '@memorylab/core';
import { generateJSON, getSchema, type JSONContent } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { CheckIcon, PageIcon, PlusIcon } from '../components/icons';
import { Menu, MenuItem, MenuSeparator } from '../components/Menu';
import { shortTitle, useToast } from '../components/Toast';
import { ImagesLeftOut } from '../editor/imagesLeftOut';
import { showDocument } from '../editor/noteMarkdown';
import { drawAtOnce, DrawAtOnceLink } from '../frame/DrawAtOnceLink';
import { useAi } from '../ai/useAi';
import { useOnline } from '../frame/frameData';
import { isOpenAgain, useScreenLocation } from '../frame/screenLocation';
import { useScreenTitle } from '../frame/screenTitle';
import { ArchivedNotice } from '../notes/ArchivedNotice';
import { ConflictNotice } from '../notes/ConflictNotice';
import { AfterDrafts, type AdoptedDraft } from '../notes/drafts';
import { belowHeldTop, HeldTop } from '../notes/HeldTop';
import { statusLabel, Toolbar } from '../notes/NoteScreen';
import { TitleField } from '../notes/TitleField';
import { useNoteSaver, type NoteText } from '../notes/useNoteSaver';
import type { CallResult } from '../storage/calls';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { useTextOnScreen } from '../studyAi/onScreen';
import { AskSelection } from '../writingAssist/askSelection';
import { WritingAssist } from '../writingAssist/WritingAssist';
import { ExtractPanel } from './extract/ExtractPanel';
import { wholeText } from './extract/pageText';
import { SelectionTools } from './extract/SelectionTools';
import { useExtraction } from './extract/useExtraction';
import { pageExtensions, storedPageExtensions } from './pageExtensions';
import { withTablesAsCode, withTablesDrawn } from './pageTables';
import { SlashMenu } from './SlashMenu';
import '../notes/NoteScreen.css';
import './PageScreen.css';

const pageSchema = getSchema(storedPageExtensions);

// Content outside the schema would open as an empty page, and the first save would write that over it.
function readable(text: string) {
  const content = pageContentOf(text);
  if (typeof content === 'string') return true;
  try {
    pageSchema.nodeFromJSON(content).check();
    return true;
  } catch {
    return false;
  }
}

const asDocument = (text: string): JSONContent => {
  const content = pageContentOf(text);
  return withTablesDrawn(typeof content === 'string' ? generateJSON(content, storedPageExtensions) : (content as JSONContent));
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const parentOf = (value: unknown) => (typeof value === 'string' ? value : null);
const pageName = (title: string) => title.trim() || 'Untitled page';

const pageTextOf = (page: ContentDocument): NoteText => ({ title: text(page.title), content: pageContentText(page.content) });

type Family = CallResult<'pageFamily'>;

type Session = { key: string; id: string; isNew: boolean; parentId: string | null; locationKey: string };

const begin = (pageId: string | undefined, parentId: string | null, locationKey: string): Session =>
  pageId
    ? { key: `${pageId} ${locationKey}`, id: pageId, isNew: false, parentId, locationKey }
    : { key: `new-${locationKey}`, id: crypto.randomUUID(), isNew: true, parentId, locationKey };

// A new page keeps its editor when it moves to its own address, and each visit to New page starts another.
function useSession(): Session {
  const { pageId, parentId = null } = useParams();
  const { key: locationKey, state } = useScreenLocation();
  const [session, setSession] = useState(() => begin(pageId, parentId, locationKey));
  const sameVisit = session.locationKey === locationKey;
  const current = pageId ? session.id === pageId && (sameVisit || !isOpenAgain(state)) : session.isNew && sameVisit;
  if (current) return session;
  const next = begin(pageId, parentId, locationKey);
  setSession(next);
  return next;
}

/** `/pages/new`, `/pages/:parentId/new` and `/pages/:pageId`: a page's title and text, saved as you write. */
export function PageScreen() {
  const { user } = useAuth();
  const session = useSession();
  if (!user) return null;
  return session.isNew ? (
    <NewPage key={session.key} userId={user.id} id={session.id} parentId={session.parentId} />
  ) : (
    <AfterDrafts key={session.key} userId={user.id} noteId={session.id}>
      {(adopted) => <SavedPage userId={user.id} id={session.id} adopted={adopted} />}
    </AfterDrafts>
  );
}

function NewPage({ userId, id, parentId }: { userId: string; id: string; parentId: string | null }) {
  const { data: page } = useQuery('getDocument', userId, id);
  const { data: family } = useQuery('pageFamily', userId, id);
  return <PageForm userId={userId} id={id} isNew page={page} family={family} parentId={parentId} initial={{ title: '', content: '' }} />;
}

function SavedPage({ userId, id, adopted }: { userId: string; id: string; adopted: AdoptedDraft | undefined }) {
  const storage = useStorage();
  const { data: page, error } = useQuery('getDocument', userId, id);
  const family = useQuery('pageFamily', userId, id);
  // useQuery gives no data both before its read and after one that found nothing.
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let current = true;
    storage.read('getDocument', userId, id).then(
      (found) => current && setMissing(!found),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [storage, userId, id]);
  // The form opens with the page as first read, or with a draft it takes up, and then follows the page itself.
  // It waits for the pages around it as well, which give it its place and its actions.
  const [initial, setInitial] = useState<NoteText | null>(null);
  if (!initial && page?.contentType === 'page' && (family.data || family.error)) {
    setInitial(adopted?.draft.text ?? pageTextOf(page));
  }
  const unreadable = initial !== null && !readable(initial.content);
  useScreenTitle(unreadable ? pageName(text(page?.title)) : undefined);
  if (unreadable) return <Unreadable />;
  if (initial) {
    return (
      <PageForm
        userId={userId}
        id={id}
        isNew={false}
        page={page}
        family={family.data}
        parentId={parentOf(page?.parentId)}
        initial={initial}
        adopted={adopted}
      />
    );
  }
  if (error || (page && page.contentType !== 'page')) return <p className="page-missing">This page couldn’t be opened.</p>;
  if (missing && !page) return <p className="page-missing">This page was deleted, or isn’t on this device yet.</p>;
  return null;
}

const Unreadable = () => <p className="page-missing">This page holds content that can’t be edited here yet.</p>;

function edited(updatedAt: unknown, now = Date.now()) {
  if (typeof updatedAt !== 'number') return undefined;
  const minutes = Math.floor((now - updatedAt) / 60_000);
  if (minutes < 1) return 'Edited just now';
  if (minutes < 60) return `Edited ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Edited ${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Edited yesterday';
  if (days < 7) return `Edited ${days} days ago`;
  const date = new Date(updatedAt);
  return `Edited ${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

const contextOf = ({ title, content }: NoteText) => [title.trim(), pagePlainText(content)].filter(Boolean).join('\n\n');

type Target = { id: string; title: string; depth: number };

// A page beneath this one is left out with every page under it, so the page can't move inside itself.
function targetsOf(nodes: PageNode[], excluded: Set<string>, depth = 0): Target[] {
  return nodes
    .filter((node) => !excluded.has(node.id))
    .flatMap((node) => [{ id: node.id, title: node.title, depth }, ...targetsOf(node.children, excluded, depth + 1)]);
}

type PageDialog = 'move' | 'delete';

function PageForm({
  userId,
  id,
  isNew,
  page,
  family,
  parentId: openedIn,
  initial,
  adopted,
}: {
  userId: string;
  id: string;
  isNew: boolean;
  page: ContentDocument | undefined;
  family: Family | undefined;
  parentId: string | null;
  initial: NoteText;
  adopted?: AdoptedDraft;
}) {
  const storage = useStorage();
  const navigate = useNavigate();
  const toast = useToast();
  const online = useOnline();
  const [title, setTitle] = useState(initial.title);
  const titleRef = useRef(title);
  const editorRef = useRef<Editor | null>(null);
  const [dialog, setDialog] = useState<PageDialog | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const parentId = page ? parentOf(page.parentId) : openedIn;
  const stored = page && pageTextOf(page);
  const storedReadable = useMemo(() => !stored || readable(stored.content), [stored?.content]);
  const titleShown = stored && !storedReadable ? stored.title : title;
  const heading = page ? pageName(titleShown) : titleShown.trim() || 'New page';
  useScreenTitle(heading);

  const [read] = useState(() => () => ({
    title: titleRef.current,
    content: editorRef.current ? JSON.stringify(withTablesAsCode(editorRef.current.getJSON())) : initial.content,
  }));
  useTextOnScreen(id, read);

  const { status, changed, conflict, keepMine, takeOther } = useNoteSaver({
    storage,
    userId,
    id,
    isNew,
    read,
    hasText: () => titleRef.current.trim() !== '' || (editorRef.current?.state.doc.textContent.trim() ?? '') !== '',
    onCreated: () => navigate(`/pages/${id}`, { replace: true }),
    stored,
    load: (next) => {
      if (!readable(next.content)) return;
      titleRef.current = next.title;
      setTitle(next.title);
      if (editorRef.current) showDocument(editorRef.current, asDocument(next.content));
    },
    adopted,
    page: { parentId },
    textOf: pageTextOf,
  });

  const [initialDocument] = useState(() => asDocument(initial.content));
  const editor = useEditor({
    extensions: [
      ...pageExtensions,
      AskSelection,
      ImagesLeftOut.configure({ place: 'Pages', onLeftOut: (message) => toast.show({ title: message }) }),
      Placeholder.configure({ placeholder: 'Start writing, or press / for headings, lists and code' }),
    ],
    content: initialDocument,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': 'Page', 'aria-multiline': 'true', class: 'note-body' },
      scrollThreshold: belowHeldTop,
      scrollMargin: belowHeldTop,
    },
    // TipTap adds a paragraph after a last list or block on any transaction, even one that only places the caret.
    onUpdate: ({ transaction }) => transaction.docChanged && changed(),
  });
  editorRef.current = editor;
  const extraction = useExtraction(userId, id, useAi() === 'on');

  const tree = pageTree(family?.pages ?? []);
  const parent = parentId ? pageTrail(tree, parentId).at(-1) : undefined;
  const subPages = page ? (pageTrail(tree, id).at(-1)?.children ?? []) : [];
  // Archived ones too, which archiving, restoring or deleting the page takes with it. Unread, there may be some.
  const hasSubPages = family ? family.below.length > 0 : true;
  const updatedAt = new Map(family?.pages.map((listed) => [listed.id, listed.updatedAt]));
  const targets: Target[] = [
    { id: '', title: 'Top level', depth: 0 },
    ...targetsOf(tree, new Set([id, ...(family?.below ?? [])])),
  ];
  const meta = page ? edited(page.updatedAt) : 'New page';

  const leave = () => navigate(parent ? `/pages/${parent.id}` : '/');
  const attempt = (run: () => Promise<unknown>, then: () => void, failed: string) => {
    setFailure(null);
    run().then(then, () => setFailure(failed));
  };
  const move = (target: string) => {
    setDialog(null);
    attempt(() => storage.write('movePage', userId, id, target || null), () => undefined, 'This page couldn’t be moved.');
  };
  const archived = page?.isArchived === true;
  const named = () => titleRef.current.trim() || 'Untitled page';
  const archive = () => {
    const name = shortTitle(named());
    let taken: unknown;
    attempt(
      async () => (taken = await storage.write('archivePage', userId, id)),
      () => {
        leave();
        // A tab still on an older build can hold the database, and its archive says nothing of what it took.
        if (!Array.isArray(taken)) return toast.show({ title: `${name} archived.` });
        const ids = taken as string[];
        const below = ids.length - 1;
        toast.show({
          title: below > 0 ? `${name} and its ${below === 1 ? 'sub-page' : `${below} sub-pages`} archived.` : `${name} archived.`,
          action: {
            label: 'Undo',
            onClick: () =>
              void storage
                .write('restorePages', userId, ids)
                .catch(() => toast.show({ title: `Memory Lab couldn’t bring ${name} back. Try again.` })),
          },
        });
      },
      'This page couldn’t be archived.',
    );
  };
  const restore = () => attempt(() => storage.write('unarchivePage', userId, id), () => undefined, 'This page couldn’t be restored.');
  const remove = () => {
    setDialog(null);
    const name = shortTitle(named());
    attempt(
      () => storage.write('deletePage', userId, id),
      () => {
        leave();
        toast.show({ title: `${name} deleted.` });
      },
      'This page couldn’t be deleted.',
    );
  };

  // The saver's later saves find that version unknown to it, so they write nothing over it.
  if (!storedReadable) return <Unreadable />;

  return (
    <div className="note-screen page-screen">
      <div className="note-column">
        <h1 className="ml-visually-hidden">{heading}</h1>
        <div className="page-head">
          <span className="page-meta">
            {parent && (
              <>
                In <Link to={`/pages/${parent.id}`}>{parent.title}</Link>
                {meta && ' · '}
              </>
            )}
            {meta}
          </span>
          <TitleField
            label="Page title"
            placeholder="Untitled"
            value={title}
            onChange={(next) => {
              titleRef.current = next;
              setTitle(next);
              changed();
            }}
            editor={editor}
            autoFocus={isNew}
          />
          {page ? (
            <DrawAtOnceLink to={`/pages/${id}/new`} className="ml-button" data-variant="secondary" data-size="md">
              <PlusIcon size={16} strokeWidth="2.4" />
              Sub-page
            </DrawAtOnceLink>
          ) : (
            <Button disabled>
              <PlusIcon size={16} strokeWidth="2.4" />
              Sub-page
            </Button>
          )}
          <Menu
            trigger={
              <Button iconOnly aria-label="Page options" disabled={!page}>
                <MoreIcon />
              </Button>
            }
          >
            <MenuItem icon={<PlusIcon size={18} />} onClick={() => navigate(`/pages/${id}/new`, drawAtOnce)}>
              Add sub-page
            </MenuItem>
            <MenuItem onClick={() => setDialog('move')}>Move to…</MenuItem>
            <MenuSeparator />
            <MenuItem onClick={archived ? restore : archive}>
              <span className="page-option">
                {archived ? 'Restore page' : 'Archive page'}
                {hasSubPages && (
                  <span className="page-option-detail">
                    {archived ? 'Its sub-pages are restored with it.' : 'Its sub-pages are archived with it.'}
                  </span>
                )}
              </span>
            </MenuItem>
            <MenuItem danger onClick={() => setDialog('delete')}>
              Delete page…
            </MenuItem>
          </Menu>
        </div>

        {archived && <ArchivedNotice onRestore={restore}>This page is archived.</ArchivedNotice>}

        {failure && (
          <p role="alert" className="page-failure">
            {failure}
          </p>
        )}

        <HeldTop
          editor={editor}
          notice={conflict && <ConflictNotice other={conflict} onKeepMine={keepMine} onTakeOther={takeOther} what="page" plainText={pagePlainText} />}
        >
          <div className="note-tools">
            <Toolbar editor={editor} />
            <span className="note-status" role="status">
              {statusLabel(status, online)}
            </span>
          </div>
        </HeldTop>
        <article className="note-sheet page-sheet">
          <EditorContent editor={editor} data-kept-text />
          {page && <SelectionTools editor={editor} extraction={extraction} />}
          <SlashMenu editor={editor} />
          <WritingAssist editor={editor} context={() => contextOf(read())} />
        </article>

        {subPages.length > 0 && (
          <section aria-labelledby={`${id}-sub-pages`} className="page-sub-pages">
            <h2 id={`${id}-sub-pages`}>Sub-pages · {subPages.length}</h2>
            <ul>
              {subPages.map((sub) => (
                <li key={sub.id}>
                  <Link to={`/pages/${sub.id}`} className="page-sub-page">
                    <PageIcon className="page-sub-page-icon" />
                    <span className="page-sub-page-text">
                      <span className="page-sub-page-title">{sub.title}</span>
                      <span className="page-meta">{edited(updatedAt.get(sub.id))}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {page && <ExtractPanel userId={userId} pageId={id} extraction={extraction} pageText={() => wholeText(editor)} />}

      <Dialog title="Move to…" open={dialog === 'move'} onOpenChange={(open) => !open && setDialog(null)}>
        <div role="radiogroup" aria-label="Move to" className="page-targets">
          {targets.map((target) => {
            const on = (parentId ?? '') === target.id;
            return (
              <button
                key={target.id}
                type="button"
                role="radio"
                aria-checked={on}
                className="page-target"
                style={{ paddingLeft: `calc(var(--space-12) + ${target.depth} * var(--space-16))` }}
                onClick={() => (on ? setDialog(null) : move(target.id))}
              >
                <span className="page-target-title">{target.title}</span>
                {on && <CheckIcon size={16} />}
              </button>
            );
          })}
        </div>
        <p className="page-targets-hint">Pages nest as deep as you like. A page can’t move inside its own sub-pages.</p>
      </Dialog>

      <AlertDialog
        title="Delete this page?"
        description={`${hasSubPages ? 'Its sub-pages are deleted too. ' : ''}Notes you saved from it stay in their decks.`}
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && setDialog(null)}
        actions={
          <>
            <AlertDialogClose>Cancel</AlertDialogClose>
            <Button variant="danger" size="lg" onClick={remove}>
              Delete page
            </Button>
          </>
        }
      />
    </div>
  );
}

function MoreIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}
