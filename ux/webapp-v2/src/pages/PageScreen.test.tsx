import { pageContentText, pagePlainText, type ContentDocument } from '@memorylab/core';
import { createDocument, deleteDocument, getDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getSchema, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { and, eq } from 'drizzle-orm';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '../auth/AuthProvider';
import { ToastProvider } from '../components/Toast';
import { routes } from '../routes';
import { StorageProvider } from '../storage/StorageProvider';
import { putCaretAtEnd } from '../test/caret';
import { clipboard } from '../test/clipboard';
import { FakeFirebase } from '../test/fakeFirebase';
import { testAuthServices } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

// Saves wait for a pause in typing, so a check for one waits longer than Testing Library's default second.
const saved = { timeout: 4000 };

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  localStorage.clear();
});

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

type Seed = Record<string, Partial<ContentDocument>>;

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...blocks: unknown[]) => ({ type: 'doc', content: blocks });

/** With `olderBuild`, the database is held by a tab on a build whose archive answers nothing. */
function openApp(url: string, pages: Seed = {}, { olderBuild = false } = {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  const { db, storage: current, sent, ...control } = testStorage();
  const storage: typeof current = olderBuild
    ? {
        ...current,
        write: ((name: string, ...args: unknown[]) =>
          (current.write as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args).then((result) =>
            name === 'archivePage' ? null : result,
          )) as typeof current.write,
      }
    : current;
  for (const [id, fields] of Object.entries(pages)) {
    createDocument(db, { id, userId, contentType: 'page', title: id, content: doc(paragraph(id)), ...fields });
    // A new document is never stored deleted.
    if (fields._deleted) deleteDocument(db, userId, id);
  }
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const view = render(
    <StrictMode>
      <StorageProvider storage={storage}>
        <ToastProvider>
          <AuthProvider services={testAuthServices(firebase)}>
            <RouterProvider router={router} />
          </AuthProvider>
        </ToastProvider>
      </StorageProvider>
    </StrictMode>,
  );
  const page = (id: string) => getDocument(db, userId, id);
  const row = (id: string) =>
    db
      .select({ archived: content.archived, deleted: content.deleted })
      .from(content)
      .where(and(eq(content.userId, userId), eq(content.id, id)))
      .get();
  const allPages = () => (db as Database).select().from(content).where(eq(content.contentType, 'page')).all().map((r) => r.document);
  const path = () => router.state.location.pathname;
  return { ...view, router, db, storage, userId, sent, page, row, allPages, path, ...control };
}

const editor = () => screen.findByRole('textbox', { name: 'Page' });
const title = () => screen.findByRole('textbox', { name: 'Page title' });
const main = () => within(screen.getByRole('main'));
// The screens open once storage says the first sync has finished.
const opened = () => screen.findByRole('main');

async function typeInPage(text: string) {
  const user = userEvent.setup();
  const body = await editor();
  await user.click(body);
  putCaretAtEnd(body.lastElementChild ?? body);
  await user.keyboard(text);
  return user;
}

async function pasteInPage(data: DataTransfer) {
  const app = openApp('/pages/p1', { p1: { content: doc(paragraph('Rome.')) } });
  const user = userEvent.setup();
  const body = await editor();
  await user.click(body);
  putCaretAtEnd(body.lastElementChild ?? body);
  await user.paste(data);
  return app;
}

const wars = `<p>Rome fought <strong>three</strong> wars.</p>
<table><tr><th>War</th><th>Years</th></tr><tr><td>First</td><td>264-241 BC</td></tr><tr><td>Second</td><td>218-201 BC</td></tr></table>
<ul><li>Carthage</li></ul>`;
const warsTable = '| War | Years |\n| --- | --- |\n| First | 264-241 BC |\n| Second | 218-201 BC |';

const withTable = doc(paragraph('Rome.'), { type: 'codeBlock', attrs: { language: 'markdown' }, content: [{ type: 'text', text: '|War|Years|\n|:-|-:|\n|First|264|' }] }, paragraph('End'));

describe('a page that holds a table', () => {
  it('opens it drawn, and saves an edit beside it without changing it', async () => {
    const app = openApp('/pages/p1', { p1: { content: withTable } });
    const body = await editor();
    expect(within(body).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['War', 'Years']);

    await typeInPage('!');

    await waitFor(() => expect(app.page('p1')?.content).toEqual({ ...withTable, content: [...withTable.content.slice(0, 2), paragraph('End!')] }), saved);
  });
});

describe('something pasted into a page’s text', () => {
  it('that holds a table keeps its rows and cells apart, in a block v1 can open, and what is around it as it was', async () => {
    const app = await pasteInPage(clipboard({ html: wars }));

    await waitFor(() => expect(pagePlainText(pageContentText(app.page('p1')?.content))).toContain(warsTable), saved);
    const content = app.page('p1')!.content as JSONContent;
    expect(content.content?.map((block) => block.type)).toEqual(['paragraph', 'codeBlock', 'bulletList', 'paragraph']);
    expect(content.content?.[0]?.content).toContainEqual({ type: 'text', marks: [{ type: 'bold' }], text: 'three' });
    // v1's page editor has TipTap's StarterKit and nothing else.
    expect(() => getSchema([StarterKit]).nodeFromJSON(content).check()).not.toThrow();
  });

  it('that holds a table alone keeps it a block of its own', async () => {
    const app = await pasteInPage(clipboard({ html: '<table><tr><td>A</td><td>B</td></tr><tr><td>X</td><td>Y</td></tr></table>' }));

    await waitFor(
      () => expect(pagePlainText(pageContentText(app.page('p1')?.content))).toBe('Rome.\n| A | B |\n| --- | --- |\n| X | Y |'),
      saved,
    );
  });

  it('that holds images puts in its text, and says the images were left out', async () => {
    const app = await pasteInPage(
      clipboard({ html: '<p>Rome fought three wars.</p><img src="https://example.com/x.png" alt="map"><p>Hannibal crossed the Alps.</p>' }),
    );

    expect(await screen.findByText('Pages can’t hold images, so only the text was pasted.')).toBeInTheDocument();
    await waitFor(() => expect(pagePlainText(pageContentText(app.page('p1')?.content))).toContain('Hannibal crossed the Alps.'), saved);
  });

  it('that is an image alone says pages can’t hold images', async () => {
    await pasteInPage(clipboard({ files: [new File(['png'], 'map.png', { type: 'image/png' })] }));

    expect(await screen.findByText('Pages can’t hold images.')).toBeInTheDocument();
  });

  it('that holds no image says nothing', async () => {
    const app = await pasteInPage(clipboard({ html: '<p>Hannibal crossed the Alps.</p>' }));

    await waitFor(() => expect(pagePlainText(pageContentText(app.page('p1')?.content))).toContain('Hannibal crossed the Alps.'), saved);
    expect(screen.queryByText(/hold images/)).not.toBeInTheDocument();
  });
});

const family: Seed = {
  thesis: { title: 'Thesis reading' },
  'week-3': { title: 'Week 3 — Energy', parentId: 'thesis' },
  mitchell: { title: 'Mitchell (1961), notes', parentId: 'week-3', isArchived: true },
  figures: { title: 'Figures to redraw', parentId: 'mitchell' },
  questions: { title: 'Questions for supervisor', parentId: 'week-3' },
  'week-4': { title: 'Week 4 — Signalling', parentId: 'thesis' },
  receptors: { title: 'Receptors', parentId: 'week-4' },
  trip: { title: 'Spanish trip prep' },
};

async function openOptions(user = userEvent.setup()) {
  await user.click(await screen.findByRole('button', { name: 'Page options' }));
  return user;
}

// The innermost element holding the text, though links and other elements break it up.
const wholeText = (text: string) => (_: string, element: Element | null) =>
  element?.textContent === text && ![...element.children].some((child) => child.textContent === text);

// The page it is in shows once the pages around it are read.
const shownIn = async (parentTitle: string) => within(await opened()).findByRole('link', { name: parentTitle });

describe('a page', () => {
  it('opens with its title and its text, as v1 stores them', async () => {
    openApp('/pages/p1', {
      p1: {
        title: 'Week 3 — Energy',
        content: doc(
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Chemiosmotic theory' }] },
          { type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'Mitchell' }, { type: 'text', text: ' proposed' }] },
        ),
      },
    });

    expect(await title()).toHaveValue('Week 3 — Energy');
    const body = await editor();
    expect(body.querySelector('h2')).toHaveTextContent('Chemiosmotic theory');
    expect(body.querySelector('strong')).toHaveTextContent('Mitchell');
  });

  it('has its title as the screen’s heading, or New page before it has one', async () => {
    const { unmount } = openApp('/pages/lecture', { lecture: { title: 'Cell respiration' } });
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(/^Cell respiration$/);
    unmount();

    openApp('/pages/new');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(/^New page$/);
  });

  it("saves its text as TipTap's JSON, which v1 reads", async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });

    await typeInPage(' y estar');

    await waitFor(() => expect(app.page('p1')?.content).toEqual(doc(paragraph('ser y estar'))), saved);
  });

  it('writes nothing when it is opened and clicked into, though it ends in a list', async () => {
    const list = doc(paragraph('Verbs:'), { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('ser')] }] });
    const app = openApp('/pages/p1', { p1: { content: list } });
    const user = userEvent.setup();

    await user.click(await editor());
    await act(() => new Promise((resolve) => setTimeout(resolve, 1000)));
    app.unmount();

    expect(app.sent.filter((write) => write.name === 'savePageText')).toEqual([]);
    expect(app.page('p1')?.content).toEqual(list);
  });

  it('saves its title as one line, going to the start of the text on Enter', async () => {
    const app = openApp('/pages/p1', { p1: { title: 'Week 3', content: doc(paragraph('ATP')) } });
    const user = userEvent.setup();

    await user.click(await title());
    await user.paste(':\nEnergy');
    await user.keyboard('{Enter}Makes ');

    await waitFor(() => expect(app.page('p1')).toMatchObject({ title: 'Week 3: Energy', content: doc(paragraph('Makes ATP')) }), saved);
  });

  it('keeps its topicId and its parent when it saves', async () => {
    const app = openApp('/pages/p1', { thesis: {}, p1: { content: doc(paragraph('ser')), topicId: 'old-topic', parentId: 'thesis' } });

    await typeInPage('!');

    await waitFor(() => expect(app.page('p1')?.content).toEqual(doc(paragraph('ser!'))), saved);
    expect(app.page('p1')).toMatchObject({ topicId: 'old-topic', parentId: 'thesis' });
  });

  it('opens with the last edit when you come back to it after storage refused to save it, and saves it as a page', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });
    app.refuseNext('savePageText');
    const user = await typeInPage('!');
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /^All notes/ }));
    await waitFor(() => expect(app.sent.some((write) => write.name === 'savePageText')).toBe(true));

    await act(() => app.router.navigate('/pages/p1'));

    expect(await editor()).toHaveTextContent('ser!');
    expect(app.page('p1')?.content).toEqual(doc(paragraph('ser!')));
  });

  it('is not edited or saved when it holds content this editor cannot show', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc({ type: 'table', content: [] }) } });
    await opened();

    expect(await main().findByText(/can’t be edited here/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Page' })).not.toBeInTheDocument();
    app.unmount();
    expect(app.page('p1')?.content).toEqual(doc({ type: 'table', content: [] }));
  });

  it.each([
    ['deleted', { p1: { _deleted: true } }],
    ['not on this device', {}],
  ])('says so when it was %s', async (_, pages) => {
    openApp('/pages/p1', pages);
    await opened();

    expect(await main().findByText('This page was deleted, or isn’t on this device yet.')).toBeInTheDocument();
  });

  it('says which page it is in, and lists its sub-pages', async () => {
    openApp('/pages/week-3', family);

    expect(await shownIn('Thesis reading')).toHaveAttribute('href', '/pages/thesis');
    const subPages = within(await main().findByRole('region', { name: /^Sub-pages/ }));
    expect(subPages.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/pages/questions']);
  });

  it('shows when it was edited, and its options, with its text, though storage is slow to read the page again', async () => {
    const app = openApp('/pages/week-3', family);
    const firstReads = app.holdReads('getDocument');
    await waitFor(() => expect(firstReads.waiting()).toBeGreaterThan(0));
    firstReads();
    app.holdReads('getDocument');

    expect(await editor()).toHaveTextContent('week-3');
    expect(main().getByText(wholeText('In Thesis reading · Edited just now'))).toBeInTheDocument();
    expect(main().queryByText(/New page/)).not.toBeInTheDocument();
    expect(main().getByRole('button', { name: 'Page options' })).toBeEnabled();
    expect(main().getByRole('link', { name: 'Sub-page' })).toHaveAttribute('href', '/pages/week-3/new');
  });

  it('says the day, month and year it was last edited, a week ago or more, whatever language the browser is in', async () => {
    // As a browser set to US English formats a date for its own language.
    vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (this: Date, _locales, options) {
      return new Intl.DateTimeFormat('en-US', options).format(this);
    });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 10, 21, 9) });
    openApp('/pages/trip', { trip: { title: 'Spanish trip prep' } });
    vi.useRealTimers();

    await editor();
    expect(main().getByText(/^Edited /)).toHaveTextContent(/^Edited 21 Nov 2025$/);
  });

  it('has no Link a note button in its toolbar, as pages link to no notes', async () => {
    openApp('/pages/trip', family);

    await editor();
    expect(within(screen.getByRole('toolbar', { name: 'Formatting' })).queryByRole('button', { name: 'Link a note' })).not.toBeInTheDocument();
  });

  it('shows nothing of itself until the pages around it are read, then the page it is in and its sub-pages with its text', async () => {
    const app = openApp('/pages/week-3', family);
    const pageReads = app.holdReads('getDocument');
    const familyReads = app.holdReads('pageFamily');
    await waitFor(() => expect(pageReads.waiting()).toBeGreaterThan(0));
    pageReads();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(screen.queryByRole('textbox', { name: 'Page' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Page title' })).not.toBeInTheDocument();

    familyReads();
    expect(await editor()).toHaveTextContent('week-3');
    expect(main().getByRole('link', { name: 'Thesis reading' })).toHaveAttribute('href', '/pages/thesis');
    expect(main().getByRole('region', { name: /^Sub-pages/ })).toBeInTheDocument();
  });
});

describe('a new page', () => {
  it('opens blank from New page in the sidebar, and is not created by opening it', async () => {
    const app = openApp('/', family);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'New page' }));

    expect(app.path()).toBe('/pages/new');
    expect(await title()).toHaveValue('');
    expect(await editor()).toHaveTextContent('');
    app.unmount();
    expect(app.allPages()).toHaveLength(Object.keys(family).length);
  });

  it('is created once, on its first text, at the top level, and moves to its own address with the editor kept', async () => {
    const app = openApp('/pages/new');
    const body = await editor();
    const user = await typeInPage('Hola');

    await waitFor(() => expect(app.path()).not.toBe('/pages/new'));
    const id = app.path().replace('/pages/', '');
    await user.keyboard(' y adiós');

    await waitFor(() => expect(app.page(id)?.content).toEqual(doc(paragraph('Hola y adiós'))), saved);
    expect(app.allPages().map((page) => page.id)).toEqual([id]);
    expect(app.page(id)).toMatchObject({ contentType: 'page', parentId: null });
    expect(await editor()).toBe(body);
    expect(body).toHaveFocus();
  });

  it.each([{ metaKey: true }, { ctrlKey: true }, { button: 1 }])('leaves a click on Sub-page with %o to the browser, which opens another tab', async (click) => {
    const app = openApp('/pages/week-3', family);
    await opened();

    const left = fireEvent.click(await main().findByRole('link', { name: 'Sub-page' }), click);

    expect(left).toBe(true);
    expect(app.path()).toBe('/pages/week-3');
  });

  it('is where the cursor starts, which a saved page leaves nowhere', async () => {
    const app = openApp('/pages/week-3', family);
    const user = userEvent.setup();
    await opened();
    const subPage = await main().findByRole('link', { name: 'Sub-page' });
    expect(document.body).toHaveFocus();

    await user.click(subPage);

    await waitFor(() => expect(app.path()).toBe('/pages/week-3/new'));
    expect(screen.getByRole('textbox', { name: 'Page title' })).toHaveFocus();
  });

  it('is started inside the open page from Sub-page, and created there', async () => {
    const app = openApp('/pages/week-3', family);
    const user = userEvent.setup();
    await opened();

    await user.click(await main().findByRole('link', { name: 'Sub-page' }));

    expect(app.path()).toBe('/pages/week-3/new');
    expect(await main().findByRole('link', { name: 'Week 3 — Energy' })).toHaveAttribute('href', '/pages/week-3');
    await user.type(await title(), 'Figures');
    await waitFor(() => expect(app.path()).not.toBe('/pages/week-3/new'));
    const id = app.path().replace('/pages/', '');
    await waitFor(() => expect(app.page(id)).toMatchObject({ title: 'Figures', parentId: 'week-3' }), saved);
  });
});

describe('Move to…', () => {
  it('offers the other pages, nested, but neither the page nor any page beneath it', async () => {
    openApp('/pages/week-3', family);
    const user = await openOptions();

    await user.click(await screen.findByRole('menuitem', { name: 'Move to…' }));

    const targets = within(await screen.findByRole('radiogroup', { name: 'Move to' })).getAllByRole('radio');
    expect(targets.map((target) => target.textContent)).toEqual([
      'Top level',
      'Spanish trip prep',
      'Thesis reading',
      'Week 4 — Signalling',
      'Receptors',
    ]);
    expect(targets.find((target) => target.getAttribute('aria-checked') === 'true')).toHaveTextContent('Thesis reading');
  });

  it('puts the page under the page picked', async () => {
    const app = openApp('/pages/week-3', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: 'Move to…' }));

    await user.click(await screen.findByRole('radio', { name: 'Receptors' }));

    await waitFor(() => expect(app.page('week-3')?.parentId).toBe('receptors'));
    expect(screen.queryByRole('radiogroup', { name: 'Move to' })).not.toBeInTheDocument();
  });

  it('puts the page at the top level', async () => {
    const app = openApp('/pages/week-3', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: 'Move to…' }));

    await user.click(await screen.findByRole('radio', { name: 'Top level' }));

    await waitFor(() => expect(app.page('week-3')?.parentId).toBeNull());
  });

  it('puts the page at the top level when the page it is in is archived', async () => {
    const app = openApp('/pages/figures', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: 'Move to…' }));

    await user.click(await screen.findByRole('radio', { name: 'Top level' }));

    await waitFor(() => expect(app.page('figures')?.parentId).toBeNull());
  });
});

describe('archiving and deleting a page', () => {
  it('archives it with its sub-pages, and goes to the page it was in', async () => {
    const app = openApp('/pages/week-3', family);
    const user = await openOptions();

    await user.click(await screen.findByRole('menuitem', { name: /^Archive page/ }));

    await waitFor(() => expect(app.path()).toBe('/pages/thesis'));
    for (const id of ['week-3', 'questions', 'mitchell', 'figures']) expect(app.row(id)?.archived, id).toBe(true);
    expect(app.row('thesis')?.archived).toBe(false);
  });

  it('says it archived the page and its sub-pages, and Undo brings back only what it archived', async () => {
    const app = openApp('/pages/week-3', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: /^Archive page/ }));

    expect(await screen.findByText('Week 3 — Energy and its 2 sub-pages archived.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(app.row('week-3')?.archived).toBe(false));
    for (const id of ['questions', 'figures']) expect(app.row(id)?.archived, id).toBe(false);
    expect(app.row('mitchell')?.archived).toBe(true);
  });

  it('names only the page it archived when it has no sub-pages', async () => {
    openApp('/pages/trip', family);
    const user = await openOptions();

    await user.click(await screen.findByRole('menuitem', { name: /^Archive page/ }));

    expect(await screen.findByText('Spanish trip prep archived.')).toBeInTheDocument();
  });

  it('says so when Undo could not bring the archived page back', async () => {
    const app = openApp('/pages/trip', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: /^Archive page/ }));
    app.refuseNext('restorePages');

    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('Memory Lab couldn’t bring Spanish trip prep back. Try again.')).toBeInTheDocument();
    expect(app.row('trip')?.archived).toBe(true);
  });

  it('says it archived the page, offering no Undo, when a tab on an older build archived it', async () => {
    const app = openApp('/pages/trip', family, { olderBuild: true });
    const user = await openOptions();

    await user.click(await screen.findByRole('menuitem', { name: /^Archive page/ }));

    expect(await screen.findByText('Spanish trip prep archived.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(app.row('trip')?.archived).toBe(true);
  });

  it('says it deleted the page', async () => {
    openApp('/pages/week-3', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: 'Delete page…' }));

    await user.click(within(await screen.findByRole('alertdialog', { name: 'Delete this page?' })).getByRole('button', { name: 'Delete page' }));

    expect(await screen.findByText('Week 3 — Energy deleted.')).toBeInTheDocument();
  });

  it('says its sub-pages go with it only when it has some', async () => {
    openApp('/pages/trip', family);
    const user = await openOptions();

    expect(await screen.findByRole('menuitem', { name: /^Archive page/ })).toHaveTextContent(/^Archive page$/);
    await user.click(screen.getByRole('menuitem', { name: 'Delete page…' }));
    expect(await screen.findByRole('alertdialog', { name: 'Delete this page?' })).toHaveTextContent(
      'Delete this page?Notes you saved from it stay in their decks.',
    );
  });

  it('says its sub-pages go with it when the pages beneath it could not be read', async () => {
    const app = openApp('/pages/trip', family);
    app.refuseReadsOf('pageFamily');
    const user = await openOptions();

    expect(await screen.findByRole('menuitem', { name: /^Archive page/ })).toHaveTextContent('Its sub-pages are archived with it.');
    await user.click(screen.getByRole('menuitem', { name: 'Delete page…' }));
    expect(await screen.findByRole('alertdialog', { name: 'Delete this page?' })).toHaveTextContent(
      'Its sub-pages are deleted too. Notes you saved from it stay in their decks.',
    );
  });

  it('says its sub-pages go with it when it has some', async () => {
    openApp('/pages/week-3', family);
    const user = await openOptions();

    expect(await screen.findByRole('menuitem', { name: /^Archive page/ })).toHaveTextContent('Its sub-pages are archived with it.');
    await user.click(screen.getByRole('menuitem', { name: 'Delete page…' }));
    expect(await screen.findByRole('alertdialog', { name: 'Delete this page?' })).toHaveTextContent(
      'Its sub-pages are deleted too. Notes you saved from it stay in their decks.',
    );
  });

  it('asks before deleting it, and keeps it when you cancel', async () => {
    const app = openApp('/pages/week-3', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: 'Delete page…' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Delete this page?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(app.row('week-3')?.deleted).toBe(false);
    expect(app.path()).toBe('/pages/week-3');
  });

  it('deletes it with its sub-pages once you confirm, and goes to the page it was in', async () => {
    const app = openApp('/pages/week-3', family);
    const user = await openOptions();
    await user.click(await screen.findByRole('menuitem', { name: 'Delete page…' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Delete this page?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete page' }));

    await waitFor(() => expect(app.path()).toBe('/pages/thesis'));
    for (const id of ['week-3', 'questions', 'mitchell', 'figures']) expect(app.row(id)?.deleted, id).toBe(true);
    expect(app.row('thesis')?.deleted).toBe(false);
  });
});

describe('an archived page', () => {
  it('says it is archived, and offers Restore in place of Archive page', async () => {
    openApp('/pages/mitchell', family);

    expect(await screen.findByText('This page is archived.')).toBeInTheDocument();
    expect(main().getByRole('button', { name: 'Restore' })).toBeInTheDocument();
    await openOptions();
    expect(await screen.findByRole('menuitem', { name: /^Restore page/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^Archive page/ })).not.toBeInTheDocument();
  });

  it('is restored with its sub-pages by Restore, and stays open', async () => {
    const app = openApp('/pages/mitchell', family);
    const user = userEvent.setup();
    await screen.findByText('This page is archived.');

    await user.click(main().getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(app.row('mitchell')?.archived).toBe(false));
    expect(app.row('figures')?.archived).toBe(false);
    await waitFor(() => expect(screen.queryByText('This page is archived.')).not.toBeInTheDocument());
    expect(app.path()).toBe('/pages/mitchell');
  });

  it('is restored by Restore page in its options', async () => {
    const app = openApp('/pages/mitchell', family);
    const user = await openOptions();

    await user.click(await screen.findByRole('menuitem', { name: /^Restore page/ }));

    await waitFor(() => expect(app.row('mitchell')?.archived).toBe(false));
    expect(app.path()).toBe('/pages/mitchell');
  });

  it('says so when it could not be restored, and stays archived', async () => {
    const app = openApp('/pages/mitchell', family);
    const user = userEvent.setup();
    await screen.findByText('This page is archived.');
    app.refuseNext('unarchivePage');

    await user.click(main().getByRole('button', { name: 'Restore' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This page couldn’t be restored.');
    expect(app.row('mitchell')?.archived).toBe(true);
  });

  it('is not said of a page that is not archived', async () => {
    openApp('/pages/week-3', family);
    await editor();

    expect(screen.queryByText('This page is archived.')).not.toBeInTheDocument();
  });
});

describe('a page changed elsewhere while it is open', () => {
  // As another tab stores a change to the page.
  const changeElsewhere = (app: ReturnType<typeof openApp>, changes: Partial<ContentDocument>, { answered = true } = {}) =>
    act(async () => {
      const written = app.storage.write('updateDocument', app.userId, 'p1', changes);
      // A held reply doesn't hold the write, nor the reads it makes the screen do.
      await (answered ? written : new Promise((resolve) => setTimeout(resolve, 10)));
    });

  it('shows a table’s cell changed elsewhere', async () => {
    const app = openApp('/pages/p1', { p1: { content: withTable } });
    await editor();

    await changeElsewhere(app, { content: JSON.parse(JSON.stringify(withTable).replace('264', '241')) as unknown });

    expect(await main().findByRole('cell', { name: '241' })).toBeInTheDocument();
  });

  it('shows the change when it has no edits of its own', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });
    await editor();

    await changeElsewhere(app, { content: doc(paragraph('ser y estar')) });

    await waitFor(async () => expect(await editor()).toHaveTextContent('ser y estar'));
  });

  it('shows the change once its own save has landed', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });
    app.holdReplies();
    await typeInPage('!');
    await waitFor(() => expect(app.sent.filter((write) => write.name === 'savePageText')).toHaveLength(1), saved);

    await changeElsewhere(app, { content: doc(paragraph('ser! y estar')) }, { answered: false });
    await act(async () => app.releaseReply());

    await waitFor(async () => expect(await editor()).toHaveTextContent('ser! y estar'));
  });

  it('does not write over the change when it has edits of its own, and shows the other version as text', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });
    await typeInPage('!');

    await changeElsewhere(app, { content: doc(paragraph('ser y estar')) });

    expect(await screen.findByRole('alert', {}, saved)).toHaveTextContent('This page was changed somewhere else');
    expect(within(screen.getByRole('group', { name: 'The other version' })).getByText('ser y estar')).toBeInTheDocument();
    expect(app.page('p1')?.content).toEqual(doc(paragraph('ser y estar')));
  });

  it('shows the other version with its lines apart', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });
    await typeInPage('!');

    await changeElsewhere(app, {
      content: doc({ type: 'paragraph', content: [{ type: 'text', text: 'ser' }, { type: 'hardBreak' }, { type: 'text', text: 'estar' }] }),
    });

    expect(await screen.findByRole('alert', {}, saved)).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'The other version' })).getByText('ser estar')).toBeInTheDocument();
  });

  it('stops editing and saves nothing over a version stored elsewhere that it cannot show', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });
    await typeInPage('!');
    const table = doc({ type: 'table', content: [] });

    await changeElsewhere(app, { content: table });

    expect(await main().findByText(/can’t be edited here/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Page' })).not.toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 1500)));
    app.unmount();
    expect(app.page('p1')?.content).toEqual(table);
  });

  it('stops editing when a version it cannot show is stored elsewhere while it has no edits', async () => {
    const app = openApp('/pages/p1', { p1: { content: doc(paragraph('ser')) } });
    await editor();

    await changeElsewhere(app, { content: doc({ type: 'table', content: [] }) });

    expect(await main().findByText(/can’t be edited here/)).toBeInTheDocument();
  });
});
