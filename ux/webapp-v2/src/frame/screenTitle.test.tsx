import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { deckApp } from '../decks/test/deckApp';
import { closeApps, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

let app: ReturnType<typeof deckApp>;

beforeEach(() => {
  app = deckApp();
  document.title = 'Memory Lab';
});

const titled = (title: string) => waitFor(() => expect(document.title).toBe(title));

describe('the browser title', () => {
  it.each([
    ['/', 'Home · Memory Lab'],
    ['/revision', 'Revise · Memory Lab'],
    ['/notes', 'All notes · Memory Lab'],
    ['/notes/new', 'New note · Memory Lab'],
    ['/connections', 'Connections · Memory Lab'],
    ['/archive', 'Archive · Memory Lab'],
    ['/pages/new', 'New page · Memory Lab'],
    ['/no-such-screen', 'Not found · Memory Lab'],
  ])('names the screen at %s', async (path, title) => {
    app.open(path);

    await titled(title);
  });

  it('names Settings, which opens over Home', async () => {
    openApp('/settings', app.firebase, app.storage);

    await titled('Settings · Memory Lab');
    closeApps();
  });

  it('is the title of the note, deck or page open, and follows from one to the next', async () => {
    const deck = app.deck('Cell Biology');
    const archived = app.deck('Last year', { isArchived: true });
    const mito = app.note({ title: 'Mitochondria' });
    const krebs = app.note({ title: 'Krebs cycle' });
    const untitled = app.note({ title: '' });
    const page = app.deck('Week 3', { contentType: 'page', content: null, parentId: null });
    const { router } = app.open(`/notes/${mito}`);
    await titled('Mitochondria · Memory Lab');

    for (const [path, title] of [
      [`/notes/${krebs}`, 'Krebs cycle · Memory Lab'],
      [`/notes/${untitled}`, 'Untitled note · Memory Lab'],
      [`/decks/${deck}`, 'Cell Biology · Memory Lab'],
      [`/decks/${archived}`, 'Last year · Memory Lab'],
      [`/pages/${page}`, 'Week 3 · Memory Lab'],
      ['/notes', 'All notes · Memory Lab'],
      [`/notes/${mito}`, 'Mitochondria · Memory Lab'],
    ] as const) {
      await act(() => router.navigate(path));
      await titled(title);
    }
  });

  it('follows the title of a new note as it is typed, saved and changed in another tab', async () => {
    const user = userEvent.setup();
    const view = app.open('/notes/new');
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Golgi');
    await titled('Golgi · Memory Lab');

    await waitFor(() => expect(view.path()).toMatch(/^\/notes\/(?!new)/), { timeout: 4000 });
    await titled('Golgi · Memory Lab');

    await screen.findByText('Saved', {}, { timeout: 4000 });
    const id = view.path().slice('/notes/'.length);
    await act(() => app.storage.write('updateDocument', app.userId, id, { title: 'Golgi apparatus' }));
    await titled('Golgi apparatus · Memory Lab');

    await user.clear(screen.getByRole('textbox', { name: 'Title' }));
    await titled('Untitled note · Memory Lab');
  });

  it('follows the title of a page as it is typed', async () => {
    const user = userEvent.setup();
    const page = app.deck('Week 3', { contentType: 'page', content: null, parentId: null });
    app.open(`/pages/${page}`);

    await user.type(await screen.findByRole('textbox', { name: 'Page title' }), ', energy');

    await titled('Week 3, energy · Memory Lab');
  });

  it('says what a missing note, deck or page would have been, not the screen before', async () => {
    const { router } = app.open('/notes');
    await titled('All notes · Memory Lab');

    for (const [path, title] of [
      ['/notes/gone', 'Note · Memory Lab'],
      ['/decks/gone', 'Deck · Memory Lab'],
      ['/pages/gone', 'Page · Memory Lab'],
    ] as const) {
      await act(() => router.navigate(path));
      await titled(title);
    }
  });

  it('stops naming a deck once it is deleted in another tab, and takes the name it is given there', async () => {
    const deck = app.deck('Cell Biology');
    app.open(`/decks/${deck}`);
    await titled('Cell Biology · Memory Lab');

    await act(() => app.storage.write('updateDocument', app.userId, deck, { title: 'Cells' }));
    await titled('Cells · Memory Lab');
    await act(() => app.storage.write('deleteDocument', app.userId, deck));

    await titled('Deck · Memory Lab');
  });

  it('names a page it can’t show, opened so or changed so in another tab', async () => {
    const table = { type: 'doc', content: [{ type: 'table', content: [] }] };
    const unshown = app.deck('Reading list', { contentType: 'page', content: table, parentId: null });
    const page = app.deck('Week 3', { contentType: 'page', content: null, parentId: null });
    const { router } = app.open(`/pages/${unshown}`);
    await screen.findByText(/can’t be edited here/);
    await titled('Reading list · Memory Lab');

    await act(() => router.navigate(`/pages/${page}`));
    await titled('Week 3 · Memory Lab');
    await act(() => app.storage.write('updateDocument', app.userId, page, { title: 'Week 3, in a table', content: table }));

    await screen.findByText(/can’t be edited here/);
    await titled('Week 3, in a table · Memory Lab');
  });

  it('names the first sync and setup', async () => {
    const first = testStorage({ firstSyncFinished: false });
    openApp('/', app.firebase, first.storage);
    await titled('Getting your notes · Memory Lab');
    closeApps();

    const setup = testStorage({ onboardingCompleted: false });
    openApp('/', app.firebase, setup.storage);
    await titled('Setup · Memory Lab');
    closeApps();
  });

  it('names a revision session, and signing in', async () => {
    const due = app.note({ title: 'Due', flashcard: { front: 'Q', back: 'A' } });
    app.open(`/revision/session?notes=${due}`);
    await titled('Revise · Memory Lab');

    await act(() => app.firebase.signOut());

    await titled('Sign in · Memory Lab');
  });
});
