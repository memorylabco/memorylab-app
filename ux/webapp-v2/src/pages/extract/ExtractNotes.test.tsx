import { connection, type ConnectionFields, type ContentDocument } from '@memorylab/core';
import { connections, createDocument, deleteDocument, updateDocument } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { and, eq } from 'drizzle-orm';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/Toast';
import { routes } from '../../routes';
import { StorageProvider } from '../../storage/StorageProvider';
import { FakeFirebase } from '../../test/fakeFirebase';
import { testAuthServices } from '../../test/renderApp';
import { fakeCaptureSuggest } from '../../suggestions/test/fakeCaptureSuggest';
import { testStorage } from '../../test/testStorage';
import { typedText } from '../../update/typedText';
import { fakeInsightExtraction, type Insight } from './test/fakeInsightExtraction';

const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (value: string) => ({ type: 'paragraph', content: [text(value)] });
const listItem = (value: string) => ({ type: 'listItem', content: [paragraph(value)] });

const mitchell = 'Mitchell proposed that the electron transport chain pumps protons across the inner membrane.';

// The Page board's page, as v1 stores it.
const week3 = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [text('Chemiosmotic theory')] },
    paragraph(mitchell),
    {
      type: 'bulletList',
      content: [listItem('How was the gradient first measured?'), listItem('Why does uncoupling produce heat?')],
    },
  ],
};

const drafted: Insight[] = [
  { title: 'Chemiosmotic theory', content: 'The chain pumps protons; ATP synthase uses the flow back to make ATP.' },
  { title: 'Reception of Mitchell’s theory', content: 'Doubted for about ten years.' },
];

let online = true;

beforeEach(() => {
  localStorage.clear();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function goOffline() {
  online = false;
  act(() => void window.dispatchEvent(new Event('offline')));
}

function goOnline() {
  online = true;
  act(() => void window.dispatchEvent(new Event('online')));
}

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

function openPage({
  notes = [],
  insights = drafted,
  page = week3,
  decks = [],
  deckFor = () => null,
  olderBuild = false,
}: {
  notes?: Partial<ContentDocument>[];
  insights?: Insight[] | (() => Insight[]);
  page?: unknown;
  decks?: Partial<ContentDocument>[];
  deckFor?: (note: { title: string }) => string | null;
  /** Whether a tab on a build that saved no draft in a deck holds the database. */
  olderBuild?: boolean;
} = {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  const { db, storage: current, sent, ...control } = testStorage();
  const storage: typeof current = olderBuild
    ? {
        ...current,
        write: (async (name: string, ...args: unknown[]) => {
          const write = current.write as (name: string, ...args: unknown[]) => Promise<unknown>;
          if (name !== 'saveExtractedNotes') return write(name, ...args);
          const [notes, ...rest] = [...args].reverse();
          await write(name, ...rest.reverse(), (notes as { id: string; title: string; content: string }[]).map(({ id, title, content }) => ({ id, title, content })));
          return null;
        }) as typeof current.write,
      }
    : current;
  createDocument(db, { id: 'week-3', userId, contentType: 'page', title: 'Week 3 — Energy', content: page });
  for (const note of notes) {
    const id = note.id ?? crypto.randomUUID();
    createDocument(db, { userId, contentType: 'note', content: '', ...note, id });
    // A new document is never stored deleted.
    if (note._deleted) deleteDocument(db, userId, id);
  }
  for (const deck of decks) createDocument(db, { userId, contentType: 'deck', ...deck, id: deck.id! });
  const deckAi = fakeCaptureSuggest(firebase, deckFor);
  const ai = fakeInsightExtraction(firebase, () => (typeof insights === 'function' ? insights() : insights));
  const router = createMemoryRouter(routes, { initialEntries: ['/pages/week-3'] });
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
  const notesSaved = () =>
    db
      .select({ document: content.document, pendingPush: content.pendingPush })
      .from(content)
      .where(and(eq(content.userId, userId), eq(content.contentType, 'note')))
      .all();
  const writes = (name: string) => sent.filter((write) => write.name === name);
  // As the content API's graph writes them, arriving with the next sync.
  const syncConnections = (...made: ConnectionFields[]) =>
    act(() =>
      storage.write(
        'storePull',
        userId,
        made.map((fields) => ({ ...connection(userId, { madeBy: 'ai', ...fields }), createdAt: Date.now(), updatedAt: Date.now(), _deleted: false })),
        { token: crypto.randomUUID() },
      ),
    );
  return { ...view, ...control, storage, db, userId, router, ai, deckAi, notesSaved, writes, syncConnections };
}

const aside = async () => within(await screen.findByRole('complementary', { name: 'Notes from this page' }));
const draft = async (title: string) => within(await screen.findByRole('article', { name: title }));

// The user drags across one block of the page, as a click and a drag there would select it.
async function select(user: ReturnType<typeof userEvent.setup>, block: string) {
  const body = await screen.findByRole('textbox', { name: 'Page' });
  await user.click(body);
  const element = within(body).getByText(block);
  act(() => {
    getSelection()!.selectAllChildren(element);
    document.dispatchEvent(new Event('selectionchange'));
  });
}

async function extractFromSelection(user: ReturnType<typeof userEvent.setup>, block = mitchell) {
  await select(user, block);
  const toolbar = within(await screen.findByRole('toolbar', { name: 'Selection' }));
  await user.click(toolbar.getByRole('button', { name: 'Extract notes' }));
}

async function extractFromPage(user: ReturnType<typeof userEvent.setup>) {
  await user.click((await aside()).getByRole('button', { name: 'Extract from the whole page' }));
}

describe('extracting notes from a page', () => {
  it("sends the text you selected with v1's insight-extraction preset, and shows what the AI drafted", async () => {
    const user = userEvent.setup();
    const app = openPage();

    await extractFromSelection(user);

    const panel = await aside();
    expect(await panel.findByRole('heading', { name: '2 notes from your selection' })).toBeInTheDocument();
    expect(app.ai.sent.map(({ text, userId }) => ({ text, userId }))).toEqual([{ text: mitchell, userId: app.userId }]);
    expect((await draft('Chemiosmotic theory')).getByText(drafted[0]!.content)).toBeInTheDocument();
    expect((await draft('Reception of Mitchell’s theory')).getByText(drafted[1]!.content)).toBeInTheDocument();
  });

  it("sends the whole page as its text, each heading, paragraph and list item on a line, not as TipTap's JSON", async () => {
    const user = userEvent.setup();
    const app = openPage();

    await extractFromPage(user);

    expect(await (await aside()).findByRole('heading', { name: '2 notes from this page' })).toBeInTheDocument();
    expect(app.ai.sent.map((sent) => sent.text)).toEqual([
      [
        'Chemiosmotic theory',
        mitchell,
        'How was the gradient first measured?',
        'Why does uncoupling produce heat?',
      ].join('\n'),
    ]);
  });

  it('sends a line break inside a paragraph as a new line, from the page or a selection', async () => {
    const user = userEvent.setup();
    const app = openPage({
      page: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [text('ser'), { type: 'hardBreak' }, text('estar')] }],
      },
    });

    await extractFromPage(user);
    await draft('Chemiosmotic theory');
    const body = await screen.findByRole('textbox', { name: 'Page' });
    await user.click(body);
    act(() => {
      getSelection()!.selectAllChildren(body.querySelector('p')!);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await user.click(
      within(await screen.findByRole('toolbar', { name: 'Selection' })).getByRole('button', { name: 'Extract notes' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Replace drafts' }));

    await waitFor(() => expect(app.ai.sent.map((sent) => sent.text)).toEqual(['ser\nestar', 'ser\nestar']));
  });

  it('asks once when Extract is pressed twice', async () => {
    const user = userEvent.setup();
    const app = openPage();
    const release = app.ai.hold();

    await user.dblClick((await aside()).getByRole('button', { name: 'Extract from the whole page' }));
    release();

    expect(await draft('Chemiosmotic theory')).toBeTruthy();
    expect(app.ai.sent).toHaveLength(1);
  });

  it('says so when the AI drafts nothing, or the request fails', async () => {
    const user = userEvent.setup();
    const app = openPage({ insights: [] });

    await extractFromPage(user);
    expect(await (await aside()).findByText('The AI found nothing to make a note of here.')).toBeInTheDocument();

    app.ai.fail = 500;
    await extractFromPage(user);
    expect(await (await aside()).findByRole('alert')).toHaveTextContent('The AI couldn’t extract notes. Try again.');
  });
});

describe('saving the drafts', () => {
  it('saves a draft with Save note as a note from this page, marked for push, and lists it as already saved', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);

    await user.click((await draft('Reception of Mitchell’s theory')).getByRole('button', { name: 'Save note' }));

    const panel = await aside();
    const saved = within(await panel.findByRole('region', { name: 'Already saved from this page · 1' }));
    const link = saved.getByRole('link', { name: /Reception of Mitchell’s theory/ });
    const [note] = app.notesSaved();
    expect(link).toHaveAttribute('href', `/notes/${note!.document.id}`);
    expect(note!.document).toMatchObject({
      title: drafted[1]!.title,
      content: drafted[1]!.content,
      referenceId: 'week-3',
    });
    expect(note!.pendingPush).toBe(true);
    expect(panel.queryByRole('article', { name: 'Reception of Mitchell’s theory' })).not.toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Save both' })).not.toBeInTheDocument();
  });

  it('saves both drafts with Save both in one write, once when it is pressed twice', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await draft('Chemiosmotic theory');
    const release = app.hold();

    await user.dblClick((await aside()).getByRole('button', { name: 'Save both' }));
    release();

    expect(
      await (await aside()).findByRole('region', { name: 'Already saved from this page · 2' }),
    ).toBeInTheDocument();
    expect(app.writes('saveExtractedNotes')).toHaveLength(1);
    expect(
      app
        .notesSaved()
        .map((note) => note.document.title)
        .sort(),
    ).toEqual(drafted.map((each) => each.title).sort());
    expect(app.notesSaved().every((note) => note.document.referenceId === 'week-3' && note.pendingPush)).toBe(true);
  });

  it('saves a draft that markdown would misread so that the note opens as it was drafted', async () => {
    const user = userEvent.setup();
    const drafting = { title: 'Stoichiometry', content: '- 2 * 3 = 6, *not italic* and [[not a link]]' };
    const app = openPage({ insights: [drafting] });
    await extractFromPage(user);
    await user.click((await draft('Stoichiometry')).getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));

    await act(() => app.router.navigate(`/notes/${app.notesSaved()[0]!.document.id}`));

    expect(await screen.findByRole('textbox', { name: 'Note' })).toHaveTextContent(drafting.content, {
      normalizeWhitespace: false,
    });
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Stoichiometry');
  });

  it('saves the draft as you changed it with Edit', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Edit' }));

    const editing = await draft('Chemiosmotic theory');
    await user.clear(editing.getByRole('textbox', { name: 'Title' }));
    await user.type(editing.getByRole('textbox', { name: 'Title' }), 'Proton gradient');
    await user.type(editing.getByRole('textbox', { name: 'Note' }), ' First measured in 1966.');
    await user.click(editing.getByRole('button', { name: 'Save note' }));

    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));
    expect(app.notesSaved()[0]!.document).toMatchObject({
      title: 'Proton gradient',
      content: `${drafted[0]!.content} First measured in 1966.`,
    });
  });

  it('counts a draft’s changes as kept, as a reload brings them back, unless the browser refuses to keep them', async () => {
    const user = userEvent.setup();
    openPage();
    await extractFromPage(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Edit' }));
    const field = (await draft('Chemiosmotic theory')).getByRole('textbox', { name: 'Note' });

    await user.type(field, ' First');
    expect(typedText()).toBe('interrupted');

    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    await user.type(field, ' measured in 1966.');
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Done' }));
    expect(typedText()).toBe('note-lost');

    refuse.mockRestore();
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Discard' }));
    expect(typedText()).toBe('interrupted');
  });

  it('cannot be changed while it saves', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Edit' }));
    const release = app.hold();

    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Save note' }));

    const saving = await draft('Chemiosmotic theory');
    expect(saving.getByRole('textbox', { name: 'Title' })).toBeDisabled();
    expect(saving.getByRole('textbox', { name: 'Note' })).toBeDisabled();
    expect(saving.getByRole('button', { name: 'Done' })).toBeDisabled();
    release();
    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));
  });

  it('leaves out of Save both a draft whose title or text was cleared, keeping it as a draft', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Edit' }));
    await user.clear((await draft('Chemiosmotic theory')).getByRole('textbox', { name: 'Note' }));

    await user.click((await aside()).getByRole('button', { name: 'Save both' }));

    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));
    expect(app.notesSaved()[0]!.document.title).toBe(drafted[1]!.title);
    expect(await draft('Chemiosmotic theory')).toBeTruthy();
  });

  it('drops a draft with Discard, saving nothing', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);

    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Discard' }));

    const panel = await aside();
    expect(panel.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument();
    expect(panel.getByRole('heading', { name: '1 note from this page' })).toBeInTheDocument();
    expect(app.writes('saveExtractedNotes')).toHaveLength(0);
  });

  it('keeps the drafts, and says so, when storage could not save them', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await draft('Chemiosmotic theory');
    app.refuseNext('saveExtractedNotes');

    await user.click((await aside()).getByRole('button', { name: 'Save both' }));

    expect(await (await aside()).findByRole('alert')).toHaveTextContent(
      'Memory Lab couldn’t save these notes. Try again.',
    );
    expect(await draft('Chemiosmotic theory')).toBeTruthy();
    expect(app.notesSaved()).toEqual([]);
  });
});

describe('drafts not yet saved', () => {
  /** Goes to Home and back, as the sidebar and the browser's Back button do. */
  async function leaveAndComeBack(user: ReturnType<typeof userEvent.setup>, { router }: ReturnType<typeof openPage>) {
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Notes from this page' })).not.toBeInTheDocument());
    await act(() => router.navigate(-1));
    await aside();
  }
  const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  const replacing = () => screen.findByRole('alertdialog', { name: 'Replace your drafts?' });

  it('are there, with your edits, when you come back to the page', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromSelection(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Edit' }));
    await user.type((await draft('Chemiosmotic theory')).getByRole('textbox', { name: 'Note' }), ' In 1961.');

    await leaveAndComeBack(user, app);

    expect(await (await aside()).findByRole('heading', { name: '2 notes from your selection' })).toBeInTheDocument();
    expect((await draft('Chemiosmotic theory')).getByText(`${drafted[0]!.content} In 1961.`)).toBeInTheDocument();
    expect(app.notesSaved()).toEqual([]);
    await user.click((await aside()).getByRole('button', { name: 'Save both' }));
    await waitFor(() => expect(app.notesSaved()).toHaveLength(2));
  });

  it('are there without the one saved, after opening it from the page', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Save note' }));
    await user.click(await (await aside()).findByRole('link', { name: /Chemiosmotic theory/ }));
    await screen.findByRole('textbox', { name: 'Note' });

    await act(() => app.router.navigate(-1));

    await draft('Reception of Mitchell’s theory');
    expect(screen.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument();
  });

  it('leave out one saved as you left the page, and keep what you write before its save is heard back', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await draft('Chemiosmotic theory');
    app.holdReplies();
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Save note' }));

    await leaveAndComeBack(user, app);

    const left = 'Reception of Mitchell’s theory';
    await draft(left);
    expect(screen.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument();
    await user.click((await draft(left)).getByRole('button', { name: 'Edit' }));
    await user.type((await draft(left)).getByRole('textbox', { name: 'Note' }), ' By 1970.');
    await act(async () => app.releaseReply());
    await leaveAndComeBack(user, app);
    expect((await draft(left)).getByText(`${drafted[1]!.content} By 1970.`)).toBeInTheDocument();
  });

  /** Saves the first draft with the answer held, and leaves the page before it comes. */
  async function leaveWhileSaving(user: ReturnType<typeof userEvent.setup>, app: ReturnType<typeof openPage>) {
    await extractFromPage(user);
    await draft('Chemiosmotic theory');
    app.holdReplies();
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Save note' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Notes from this page' })).not.toBeInTheDocument());
    await act(async () => app.releaseReply());
  }

  it('leave out one saved as you left the page, though its note was archived since', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await leaveWhileSaving(user, app);
    updateDocument(app.db, app.userId, app.notesSaved()[0]!.document.id, { isArchived: true });

    await act(() => app.router.navigate(-1));
    await draft('Reception of Mitchell’s theory');
    await act(async () => app.releaseReply());

    expect(screen.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument();
    expect(app.notesSaved()).toHaveLength(1);
  });

  it('show one saved as you left the page, but not to edit, while storage can’t say it was saved', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await leaveWhileSaving(user, app);
    app.refuseNext('saveExtractedNotes');

    await act(() => app.router.navigate(-1));
    await draft('Reception of Mitchell’s theory');
    await act(async () => app.releaseReply());

    expect(await (await aside()).findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save');
    const doubtful = await draft('Chemiosmotic theory');
    expect(doubtful.getByRole('button', { name: 'Edit' })).toBeDisabled();
    await user.click(doubtful.getByRole('button', { name: 'Save note' }));
    await act(async () => app.releaseReply());
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument());
    expect(app.notesSaved()).toHaveLength(1);
  });

  it('can’t be extracted over until it is known which are left', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await leaveWhileSaving(user, app);

    await act(() => app.router.navigate(-1));
    await draft('Reception of Mitchell’s theory');

    expect((await aside()).getByRole('button', { name: 'Extract from the whole page' })).toBeDisabled();
    await select(user, mitchell);
    const toolbar = within(await screen.findByRole('toolbar', { name: 'Selection' }));
    expect(toolbar.getByRole('button', { name: 'Extract notes' })).toBeDisabled();
    await act(async () => app.releaseReply());
    await waitFor(() => expect(toolbar.getByRole('button', { name: 'Extract notes' })).toBeEnabled());
    expect((await aside()).getByRole('button', { name: 'Extract from the whole page' })).toBeEnabled();
  });

  it('stay gone once discarded', async () => {
    const user = userEvent.setup();
    const app = openPage({ insights: drafted.slice(0, 1) });
    await extractFromPage(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Discard' }));

    await leaveAndComeBack(user, app);

    await settled();
    expect(screen.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument();
  });

  it.each([
    ['the whole page', extractFromPage],
    ['a selection', extractFromSelection],
  ])('are replaced by extracting again from %s only once you agree', async (_, extractAgain) => {
    const user = userEvent.setup();
    let insights = drafted;
    const app = openPage({ insights: () => insights });
    await extractFromPage(user);
    await draft('Chemiosmotic theory');
    insights = [{ title: 'Uncoupling', content: 'It makes heat.' }];

    await extractAgain(user);
    await user.click(within(await replacing()).getByRole('button', { name: 'Keep drafts' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await draft('Chemiosmotic theory');
    expect(app.ai.sent).toHaveLength(1);

    await extractAgain(user);
    await user.click(within(await replacing()).getByRole('button', { name: 'Replace drafts' }));
    await draft('Uncoupling');
    expect(screen.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument();
  });

  it('are kept when the AI drafts nothing to replace them with, or fails', async () => {
    const user = userEvent.setup();
    let insights = drafted;
    const app = openPage({ insights: () => insights });
    await extractFromPage(user);
    await draft('Chemiosmotic theory');

    insights = [];
    await extractFromPage(user);
    await user.click(within(await replacing()).getByRole('button', { name: 'Replace drafts' }));
    expect(await (await aside()).findByText('The AI found nothing to make a note of here.')).toBeInTheDocument();
    await draft('Chemiosmotic theory');

    app.ai.fail = 500;
    await extractFromPage(user);
    await user.click(within(await replacing()).getByRole('button', { name: 'Replace drafts' }));
    expect(await (await aside()).findByRole('alert')).toHaveTextContent('The AI couldn’t extract notes. Try again.');
    await draft('Chemiosmotic theory');
  });
});

describe('the deck suggested for a draft', () => {
  const decks = [
    { id: 'cells', title: 'Cell Biology' },
    { id: 'history', title: 'History of science' },
    { id: 'old', title: 'Old deck', isArchived: true },
  ];
  const theory = 'Chemiosmotic theory';
  const reception = 'Reception of Mitchell’s theory';
  const byTitle = ({ title }: { title: string }) => (title === theory ? 'cells' : null);
  const deckOf = (app: ReturnType<typeof openPage>, title: string) =>
    app.notesSaved().find((note) => note.document.title === title)?.document.topicId;

  it('is shown on the draft, chosen from the decks not archived, and the note is saved in it', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle });
    await extractFromPage(user);

    expect(await (await draft(theory)).findByText('Cell Biology · suggested')).toBeInTheDocument();
    await waitFor(async () => expect((await draft(reception)).queryByText(/Suggesting/)).not.toBeInTheDocument());
    expect((await draft(reception)).queryByText(/suggested/)).not.toBeInTheDocument();
    expect(app.deckAi.sent.map(({ title, content, decks }) => ({ title, content, decks }))).toEqual(
      drafted.map((note) => ({ ...note, decks: [{ id: 'cells', title: 'Cell Biology' }, { id: 'history', title: 'History of science' }] })),
    );

    await user.click((await aside()).getByRole('button', { name: 'Save both' }));
    await waitFor(() => expect(app.notesSaved()).toHaveLength(2));
    expect(deckOf(app, theory)).toBe('cells');
    expect(deckOf(app, reception)).toBeNull();
  });

  it('is none for a draft saved before the suggestion comes', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle });
    const release = app.deckAi.hold();
    await extractFromPage(user);
    expect(await (await draft(theory)).findByText('Suggesting a deck…')).toBeInTheDocument();

    await user.click((await draft(theory)).getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));
    release();

    expect(deckOf(app, theory)).toBeNull();
  });

  it('is asked for again when it came while the draft could not be saved', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle, insights: drafted.slice(0, 1) });
    const answer = app.deckAi.hold();
    await extractFromPage(user);
    await (await draft(theory)).findByText('Suggesting a deck…');
    app.refuseNext('saveExtractedNotes');
    app.holdReplies();
    await user.click((await draft(theory)).getByRole('button', { name: 'Save note' }));
    await act(async () => {
      answer();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    await act(async () => app.releaseReply());

    expect(await (await draft(theory)).findByText('Cell Biology · suggested')).toBeInTheDocument();
  });

  it('is still shown, and not asked for again, once back online after a save failed offline', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle });
    await extractFromPage(user);
    await (await draft(theory)).findByText('Cell Biology · suggested');
    await waitFor(() => expect(screen.queryByText('Suggesting a deck…')).not.toBeInTheDocument());

    goOffline();
    app.refuseNext('saveExtractedNotes');
    await user.click((await aside()).getByRole('button', { name: 'Save both' }));
    await (await aside()).findByRole('alert');
    goOnline();

    expect(await (await draft(theory)).findByText('Cell Biology · suggested')).toBeInTheDocument();
    expect((await draft(reception)).queryByText(/Suggesting/)).not.toBeInTheDocument();
    expect(app.deckAi.sent).toHaveLength(2);
  });

  it('is where the note goes though a tab on an older build, which saves drafts in no deck, saves it', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle, olderBuild: true });
    await extractFromPage(user);
    await (await draft(theory)).findByText('Cell Biology · suggested');

    await user.click((await aside()).getByRole('button', { name: 'Save both' }));

    await waitFor(() => expect(app.notesSaved()).toHaveLength(2));
    await waitFor(() => expect(deckOf(app, theory)).toBe('cells'));
    expect(deckOf(app, reception)).toBeNull();
  });

  it('is not asked for again when you come back to the page', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle });
    await extractFromPage(user);
    await (await draft(theory)).findByText('Cell Biology · suggested');
    await waitFor(() => expect(screen.queryByText('Suggesting a deck…')).not.toBeInTheDocument());

    await act(() => app.router.navigate('/'));
    await act(() => app.router.navigate(-1));

    expect(await (await draft(theory)).findByText('Cell Biology · suggested')).toBeInTheDocument();
    expect(app.deckAi.sent).toHaveLength(2);
  });

  it('is none while offline, and there once back online', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle });
    const release = app.deckAi.hold();
    await extractFromPage(user);
    await (await draft(theory)).findByText('Suggesting a deck…');

    goOffline();
    expect((await draft(theory)).queryByText('Suggesting a deck…')).not.toBeInTheDocument();
    release();
    goOnline();
    expect(await (await draft(theory)).findByText('Cell Biology · suggested')).toBeInTheDocument();

    goOffline();
    expect((await draft(theory)).queryByText(/suggested/)).not.toBeInTheDocument();
    await user.click((await draft(theory)).getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));
    expect(deckOf(app, theory)).toBeNull();
  });

  it('goes once the deck is archived', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle });
    await extractFromPage(user);
    await (await draft(theory)).findByText('Cell Biology · suggested');

    await act(() => app.storage.write('archiveDeck', app.userId, 'cells', true));

    await waitFor(async () => expect((await draft(theory)).queryByText(/suggested/)).not.toBeInTheDocument());
  });

  it('is left out when the request fails, and the draft still saves', async () => {
    const user = userEvent.setup();
    const app = openPage({ decks, deckFor: byTitle });
    app.deckAi.fail = 500;
    await extractFromPage(user);
    await waitFor(() => expect(app.deckAi.sent).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText('Suggesting a deck…')).not.toBeInTheDocument());

    await user.click((await draft(theory)).getByRole('button', { name: 'Save note' }));

    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));
    expect(deckOf(app, theory)).toBeNull();
  });
});

it('stops the request when AI is turned off while it drafts, and can extract again once it is on', async () => {
  const user = userEvent.setup();
  const app = openPage();
  const release = app.ai.hold();
  await extractFromPage(user);
  expect(await (await aside()).findByText('Extracting notes…')).toBeInTheDocument();

  await act(() => app.storage.write('answerAi', app.userId, false));

  const panel = await aside();
  expect(await panel.findByText('AI is off, so it can’t extract notes.')).toBeInTheDocument();
  expect(panel.queryByText(/You went offline/)).not.toBeInTheDocument();
  release();
  await user.click(panel.getByRole('button', { name: 'Turn on AI' }));
  await waitFor(() => expect(panel.getByRole('button', { name: 'Extract from the whole page' })).toBeEnabled());
  expect(panel.queryByText(/You went offline/)).not.toBeInTheDocument();
});

describe('offline', () => {
  it('is off, and says so', async () => {
    const user = userEvent.setup();
    online = false;
    const app = openPage();

    const panel = await aside();
    expect(panel.getByText('Extracting notes needs a connection.')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Extract from the whole page' })).toBeDisabled();
    await select(user, mitchell);
    expect(
      within(await screen.findByRole('toolbar', { name: 'Selection' })).getByRole('button', { name: 'Extract notes' }),
    ).toBeDisabled();
    expect(app.ai.sent).toEqual([]);
  });

  it('stops the request when the connection drops while the AI drafts, and shows nothing it sends later', async () => {
    const user = userEvent.setup();
    const app = openPage();
    const release = app.ai.hold();
    await extractFromPage(user);
    expect(await (await aside()).findByText('Extracting notes…')).toBeInTheDocument();

    goOffline();

    expect(
      await (await aside()).findByText('You went offline, so the AI stopped. Extract again once you’re back.'),
    ).toBeInTheDocument();
    expect(app.ai.sent[0]!.aborted()).toBe(true);
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('article', { name: 'Chemiosmotic theory' })).not.toBeInTheDocument();
  });

  it('keeps the drafts it has, which save while offline', async () => {
    const user = userEvent.setup();
    const app = openPage();
    await extractFromPage(user);
    await draft('Chemiosmotic theory');

    goOffline();
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Save note' }));

    await waitFor(() => expect(app.notesSaved()).toHaveLength(1));
  });
});

describe('Already saved from this page', () => {
  it('lists the notes saved from it, by v1 too, with their cards, but none archived, deleted or from another page', async () => {
    const fromPage = { referenceId: 'week-3', topicId: null };
    openPage({
      notes: [
        { ...fromPage, title: 'Electron transport chain', flashcard: { front: 'Complexes?', back: 'Four' } },
        { ...fromPage, title: 'Uncoupling proteins', cloze: { text: 'UCP1 makes {{c1::heat}}', answers: ['heat'] } },
        { ...fromPage, title: 'ATP synthase as a rotor' },
        { ...fromPage, title: 'Archived', isArchived: true },
        { ...fromPage, title: 'Deleted', _deleted: true },
        { referenceId: 'week-4', title: 'From another page' },
      ],
    });

    const saved = within(await (await aside()).findByRole('region', { name: 'Already saved from this page · 3' }));
    expect(saved.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'ATP synthase as a rotorNo cards',
      'Electron transport chainFlashcard',
      'Uncoupling proteinsCloze',
    ]);
  });

  it('is left out while nothing has been saved from the page', async () => {
    openPage();

    expect((await aside()).queryByRole('region', { name: /Already saved/ })).not.toBeInTheDocument();
  });
});

describe('Connects to what you read', () => {
  const fromPage = { referenceId: 'week-3', topicId: null };
  const earlier = [
    { id: 'pmf', referenceId: 'week-2', title: 'Proton-motive force' },
    { id: 'heat', referenceId: 'week-1', title: 'Brown fat' },
    { id: 'quick', title: 'ATP is the cell’s currency' },
  ];
  const connectsTo = async () => within(await (await aside()).findByRole('region', { name: 'Connects to what you read' }));
  const shown = async () =>
    (await connectsTo()).getAllByRole('listitem').map((item) => within(item).getByRole('link').textContent);

  it('shows, once a saved note’s connections sync, the notes from other sources it connects to, with each type and reason', async () => {
    const user = userEvent.setup();
    const app = openPage({ notes: earlier });
    await extractFromPage(user);
    await user.click((await draft('Chemiosmotic theory')).getByRole('button', { name: 'Save note' }));
    await (await aside()).findByRole('region', { name: 'Already saved from this page · 1' });
    const saved = app.notesSaved().find((note) => note.document.title === 'Chemiosmotic theory')!.document.id;

    await app.syncConnections({
      fromNoteId: 'pmf',
      toNoteId: saved,
      relation: 'prerequisite',
      reason: 'The proton gradient is what the chain builds.',
      confidence: 0.8,
    });

    const [item] = (await connectsTo()).getAllByRole('listitem');
    expect(item).toHaveTextContent('Prerequisite');
    expect(item).toHaveTextContent('Proton-motive force is a prerequisite for Chemiosmotic theory');
    expect(item).toHaveTextContent('The proton gradient is what the chain builds.');
    await user.click(within(item!).getByRole('link', { name: 'Proton-motive force' }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/notes/pmf'));
  });

  it('shows the five surest, and none to a note from this page', async () => {
    const others = Array.from({ length: 6 }, (_, i) => ({ id: `other-${i}`, referenceId: `week-${i + 4}`, title: `Other ${i}` }));
    const app = openPage({
      notes: [{ ...fromPage, id: 'etc', title: 'Electron transport chain' }, { ...fromPage, id: 'atp', title: 'ATP synthase' }, ...others],
    });
    await (await aside()).findByRole('region', { name: 'Already saved from this page · 2' });

    await app.syncConnections(
      { fromNoteId: 'etc', toNoteId: 'atp', confidence: 1 },
      ...others.map((other, i) => ({ fromNoteId: i % 2 ? 'etc' : 'atp', toNoteId: other.id, confidence: i / 10 })),
    );

    await waitFor(async () => expect(await shown()).toEqual(['Other 5', 'Other 4', 'Other 3', 'Other 2', 'Other 1']));
  });

  it('takes away a connection removed with ×, kept as removed for the AI not to propose again', async () => {
    const user = userEvent.setup();
    const app = openPage({ notes: [{ ...fromPage, id: 'etc', title: 'Electron transport chain' }, ...earlier] });
    await app.syncConnections({ fromNoteId: 'etc', toNoteId: 'pmf', confidence: 0.9 }, { fromNoteId: 'quick', toNoteId: 'etc', confidence: 0.4 });
    await waitFor(async () => expect(await shown()).toEqual(['Proton-motive force', 'ATP is the cell’s currency']));

    await user.click((await connectsTo()).getByRole('button', { name: 'Remove connection to Proton-motive force' }));

    await waitFor(async () => expect(await shown()).toEqual(['ATP is the cell’s currency']));
    expect(connections(app.db, app.userId).find((each) => each.toNoteId === 'pmf')).toMatchObject({ state: 'removed' });
  });

  it('brings back a connection removed with x when Undo is clicked', async () => {
    const user = userEvent.setup();
    const app = openPage({ notes: [{ ...fromPage, id: 'etc', title: 'Electron transport chain' }, ...earlier] });
    await app.syncConnections({ fromNoteId: 'etc', toNoteId: 'pmf', confidence: 0.9 }, { fromNoteId: 'quick', toNoteId: 'etc', confidence: 0.4 });
    await waitFor(async () => expect(await shown()).toEqual(['Proton-motive force', 'ATP is the cell’s currency']));

    await user.click((await connectsTo()).getByRole('button', { name: 'Remove connection to Proton-motive force' }));
    await waitFor(async () => expect(await shown()).toEqual(['ATP is the cell’s currency']));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(async () => expect(await shown()).toEqual(['Proton-motive force', 'ATP is the cell’s currency']));
    expect(connections(app.db, app.userId).find((each) => each.toNoteId === 'pmf')).toMatchObject({ state: 'applied', confidence: 0.9 });
  });

  it('keeps a connection, and says so, when storage could not remove it', async () => {
    const user = userEvent.setup();
    const app = openPage({ notes: [{ ...fromPage, id: 'etc', title: 'Electron transport chain' }, ...earlier] });
    await app.syncConnections({ fromNoteId: 'etc', toNoteId: 'pmf', confidence: 0.9 });
    app.refuseNext('removeConnection');

    await user.click(await (await connectsTo()).findByRole('button', { name: 'Remove connection to Proton-motive force' }));

    expect(await (await connectsTo()).findByRole('alert')).toHaveTextContent('Memory Lab couldn’t remove this connection. Try again.');
    expect(await shown()).toEqual(['Proton-motive force']);
  });

  it('is left out while the page’s notes connect to nothing, as with no graph', async () => {
    const app = openPage({ notes: [{ ...fromPage, id: 'etc', title: 'Electron transport chain' }, ...earlier] });
    await (await aside()).findByRole('region', { name: 'Already saved from this page · 1' });

    await app.syncConnections({ fromNoteId: 'quick', toNoteId: 'heat', confidence: 0.9 });

    expect((await aside()).queryByRole('region', { name: 'Connects to what you read' })).not.toBeInTheDocument();
  });
});
