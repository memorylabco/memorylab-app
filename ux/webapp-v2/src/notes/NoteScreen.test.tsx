import { allNotes, createNote, getDocument, type Database } from '@memorylab/storage';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '../auth/AuthProvider';
import { routes } from '../routes';
import { StorageProvider } from '../storage/StorageProvider';
import { FakeFirebase } from '../test/fakeFirebase';
import { testAuthServices } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

// Saves wait for a pause in typing, so a check for one waits longer than Testing Library's default second.
const saved = { timeout: 4000 };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

function openApp(path: string, seed: (db: Database, userId: string) => void = () => {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  const { db, storage, sent, ...control } = testStorage();
  seed(db, userId);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <StrictMode>
      <StorageProvider storage={storage}>
        <AuthProvider services={testAuthServices(firebase)}>
          <RouterProvider router={router} />
        </AuthProvider>
      </StorageProvider>
    </StrictMode>,
  );
  const note = (id: string) => getDocument(db, userId, id);
  const updatesTo = (id: string) => sent.filter((write) => write.name !== 'createNote' && write.args[1] === id).length;
  return { ...view, router, db, userId, note, notes: () => allNotes(db, userId), updatesTo, ...control };
}

const aNote = (content: string, title = 'Verbs') => (db: Database, userId: string) =>
  createNote(db, userId, 'n1', { title, content, tags: ['spanish'], topicId: null });

const editor = () => screen.findByRole('textbox', { name: 'Note' });
const status = () => screen.getByRole('status');
const title = () => screen.findByRole('textbox', { name: 'Title' });

async function typeInNote(text: string) {
  const user = userEvent.setup();
  const body = await editor();
  await user.click(body);
  // jsdom lays out no text, so the caret is put at the end of the note as a click there would.
  const selection = document.getSelection()!;
  selection.selectAllChildren(body.lastElementChild ?? body);
  selection.collapseToEnd();
  await user.keyboard(text);
  return user;
}

describe('a note', () => {
  it('opens with its title and its text', async () => {
    openApp('/notes/n1', aNote('## Present tense\n\n**ser** and estar'));

    expect(await title()).toHaveValue('Verbs');
    const body = await editor();
    expect(body.querySelector('h2')).toHaveTextContent('Present tense');
    expect(body.querySelector('strong')).toHaveTextContent('ser');
  });

  it('saves the markdown once a pause follows a run of keystrokes', async () => {
    const app = openApp('/notes/n1', aNote('ser'));

    await typeInNote(' y estar');

    await waitFor(() => expect(app.note('n1')?.content).toBe('ser y estar'), saved);
    expect(app.updatesTo('n1')).toBe(1);
  });

  it('saves a changed title', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();

    await user.type(await title(), ' and nouns');

    await waitFor(() => expect(app.note('n1')?.title).toBe('Verbs and nouns'), saved);
    expect(app.note('n1')?.content).toBe('ser');
  });

  it('keeps what it does not edit, such as its tags', async () => {
    const app = openApp('/notes/n1', aNote('ser'));

    await typeInNote('!');

    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'), saved);
    expect(app.note('n1')?.tags).toEqual(['spanish']);
  });

  it('saves the last edit at once when you leave the note', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');

    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /^All notes/ }));

    expect(app.updatesTo('n1')).toBe(1);
    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'));
  });

  it('saves the last edit at once when the tab closes', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(app.updatesTo('n1')).toBe(1);
    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'));
  });

  it('saves the last edit at once when the editor goes away', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');

    app.unmount();

    expect(app.updatesTo('n1')).toBe(1);
    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'));
  });

  it('opens with the last edit when you come back to it after storage refused to save it', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    app.refuseNext('updateDocument');
    const user = await typeInNote('!');
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /^All notes/ }));
    await waitFor(() => expect(app.updatesTo('n1')).toBe(1));

    await act(() => app.router.navigate('/notes/n1'));

    expect(await editor()).toHaveTextContent('ser!');
    expect(app.note('n1')?.content).toBe('ser!');
  });

  it('saves nothing when nothing was edited', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await editor();

    app.unmount();

    expect(app.updatesTo('n1')).toBe(0);
  });

  it('types an n when N is pressed in the editor', async () => {
    const app = openApp('/notes/n1', aNote('ser'));

    await typeInNote('n');

    expect(app.router.state.location.pathname).toBe('/notes/n1');
    await waitFor(() => expect(app.note('n1')?.content).toBe('sern'), saved);
  });

  it('formats the selected text from the toolbar', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('{Control>}a{/Control}');

    await user.click(screen.getByRole('button', { name: 'Bold' }));

    await waitFor(() => expect(app.note('n1')?.content).toBe('**ser**'), saved);
  });

  it('opens the note a link points to when the link is clicked', async () => {
    const app = openApp('/notes/n1', aNote('See [[n2|Estar]] next'));
    const user = userEvent.setup();
    await editor();

    await user.click(screen.getByText('Estar'));

    expect(app.router.state.location.pathname).toBe('/notes/n2');
  });

  it('says Saved only once the latest save has landed', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    app.holdReplies();
    const user = await typeInNote('!');
    await waitFor(() => expect(app.updatesTo('n1')).toBe(1), saved);
    await user.keyboard('?');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    await act(async () => app.releaseReply());
    expect(status()).toHaveTextContent('Saving…');
    await act(async () => app.releaseReply());
    expect(status()).toHaveTextContent('Saved');
  });

  it('says Saved once the latest save lands, though an earlier one failed', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    app.holdReplies();
    app.refuseNext('updateDocument');
    const user = await typeInNote('!');
    await waitFor(() => expect(app.updatesTo('n1')).toBe(1), saved);
    await user.keyboard('?');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    await act(async () => app.releaseReply());
    await act(async () => app.releaseReply());

    expect(status()).toHaveTextContent('Saved');
    expect(app.note('n1')?.content).toBe('ser!?');
  });

  it('saves on the device while offline, and says so', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const app = openApp('/notes/n1', aNote('ser'));

    await typeInNote('!');

    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'), saved);
    expect(screen.getByText('Saved on this device')).toBeInTheDocument();
  });
});

describe('a new note', () => {
  it('is not created by opening it', async () => {
    const app = openApp('/notes/new');
    await editor();

    app.unmount();

    expect(app.notes()).toEqual([]);
  });

  it('is not created by typing only spaces', async () => {
    const app = openApp('/notes/new');

    await typeInNote('   ');
    app.unmount();

    expect(app.notes()).toEqual([]);
  });

  it('is created once, on its first text, and moves to its own address with the editor kept', async () => {
    const app = openApp('/notes/new');
    const body = await editor();
    const user = await typeInNote('Hola');

    await waitFor(() => expect(app.router.state.location.pathname).not.toBe('/notes/new'));
    const id = app.router.state.location.pathname.replace('/notes/', '');
    await user.keyboard(' y adiós');

    await waitFor(() => expect(app.note(id)?.content).toBe('Hola y adiós'), saved);
    expect(app.notes().map((note) => note.id)).toEqual([id]);
    expect(await editor()).toBe(body);
    expect(body).toHaveFocus();
  });

  it('is not created by formatting before any text', async () => {
    const app = openApp('/notes/new');
    const user = userEvent.setup();
    await user.click(await editor());

    await user.click(screen.getByRole('button', { name: 'Code' }));
    await user.click(screen.getByRole('button', { name: 'Heading' }));
    app.unmount();

    expect(app.notes()).toEqual([]);
  });

  it('is created with all its text once storage takes it, after a failed first save', async () => {
    const app = openApp('/notes/new');
    app.refuseNext('createNote');

    await typeInNote('Hola y adiós');

    await waitFor(() => expect(app.notes().map((note) => note.content)).toEqual(['Hola y adiós']), saved);
  });

  it('is created by a title alone', async () => {
    const app = openApp('/notes/new');
    const user = userEvent.setup();

    await user.type(await title(), 'Verbs');

    await waitFor(() => expect(app.notes().map((note) => note.title)).toEqual(['Verbs']), saved);
  });

  it('starts afresh when N is pressed after one was created', async () => {
    const app = openApp('/notes/new');
    const user = await typeInNote('First');
    await waitFor(() => expect(app.router.state.location.pathname).not.toBe('/notes/new'));
    await user.click(document.body);

    await user.keyboard('n');
    await typeInNote('Second');

    await waitFor(() => expect(app.notes().map((note) => note.content).sort()).toEqual(['First', 'Second']), saved);
  });
});
