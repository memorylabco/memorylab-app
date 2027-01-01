import { connectionId } from '@memorylab/core';
import { saveConnection } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountsLeft, markBack } from '../account/left';
import { writeDraft } from '../notes/drafts';
import { closeApps, currentPath, openApp, reloadApp } from '../test/renderApp';
import { settingsApp } from './test/settingsApp';

let app: ReturnType<typeof settingsApp>;
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  app = settingsApp();
  user = userEvent.setup();
  app.deck('Cell Biology', { id: 'cells' });
  app.deck('Week 3', { id: 'week', contentType: 'page', content: null, parentId: null });
  app.note({ id: 'mito', title: 'Mitochondria', topicId: 'cells' });
  app.note({ id: 'krebs', title: 'Krebs cycle', topicId: 'cells' });
});

afterEach(() => {
  vi.restoreAllMocks();
  closeApps();
  accountsLeft().forEach(markBack);
  localStorage.clear();
});

const settings = () => screen.findByRole('dialog', { name: 'Settings' });
const openSettings = async () => {
  await user.click(await screen.findByRole('link', { name: 'Profile and settings' }));
  return settings();
};
const closeSettings = async () => {
  await user.click(within(await settings()).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument());
};
const titled = (title: string) => waitFor(() => expect(document.title).toBe(`${title} · Memory Lab`));

// An open dialog hides the page behind it from assistive technology.
const behind = { hidden: true };
const breadcrumb = () => screen.getByRole('navigation', { name: 'Breadcrumb', ...behind });

describe('Settings opened from a screen', () => {
  it.each([
    ['/', 'Home', () => screen.findByRole('heading', { level: 1 })],
    ['/notes', 'All notes', () => screen.findByRole('searchbox', { name: 'Filter notes' })],
    ['/notes/new', 'All notesNew note', () => screen.findByRole('textbox', { name: 'Title' })],
    ['/notes/mito', 'All notesNote', () => screen.findByRole('textbox', { name: 'Title' })],
    ['/decks/cells', 'DecksCell Biology', () => screen.findByRole('searchbox', { name: 'Search this deck' })],
    ['/pages/week', 'PagesWeek 3', () => screen.findByRole('textbox', { name: 'Page title' })],
    ['/pages/new', 'PagesUntitled', () => screen.findByRole('textbox', { name: 'Page title' })],
    ['/connections', 'Connections', () => screen.findByRole('searchbox', { name: 'Find a note' })],
    ['/archive', 'Archive', () => screen.findByRole('heading', { level: 1, name: 'Archive' })],
  ])('leaves %s behind it, and there after it closes', async (path, crumbs, find) => {
    const view = app.open(path);
    const part = await find();
    await waitFor(() => expect(breadcrumb()).toHaveTextContent(crumbs));

    await openSettings();

    expect(view.path()).toBe('/settings');
    expect(part).toBeInTheDocument();
    expect(breadcrumb()).toHaveTextContent(crumbs);

    await closeSettings();

    expect(view.path()).toBe(path);
    expect(part).toBeInTheDocument();
  });

  it('keeps what was typed, the notes ticked and the filter in All notes', async () => {
    const view = app.open('/notes?filter=no-cards');
    await user.type(await screen.findByRole('searchbox', { name: 'Filter notes' }), 'krebs');
    await user.click(await screen.findByRole('checkbox', { name: 'Select Krebs cycle' }));

    await openSettings();
    await closeSettings();

    expect(view.path()).toBe('/notes?filter=no-cards');
    expect(screen.getByRole('searchbox', { name: 'Filter notes' })).toHaveValue('krebs');
    expect(screen.getByRole('checkbox', { name: 'Select Krebs cycle' })).toBeChecked();
  });

  it('keeps Study AI open, with what was typed in it', async () => {
    app.open('/notes/mito');
    await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
    const box = await screen.findByRole('textbox', { name: 'Ask Study AI' });
    await user.type(box, 'Why cristae?');

    await openSettings();
    expect(box).toBeInTheDocument();
    await closeSettings();

    expect(screen.getByRole('textbox', { name: 'Ask Study AI' })).toBe(box);
    expect(box).toHaveValue('Why cristae?');
  });

  it('keeps a note being written on screen, and saves it', async () => {
    const view = app.open('/notes/new');
    const title = await screen.findByRole('textbox', { name: 'Title' });
    await user.type(title, 'Golgi');

    await openSettings();
    await waitFor(async () => expect((await app.storage.read('allNotes', app.userId)).map((note) => note.title)).toContain('Golgi'), {
      timeout: 4000,
    });
    await closeSettings();

    expect(view.path()).toMatch(/^\/notes\/(?!new)/);
    expect(title).toBeInTheDocument();
    expect(title).toHaveValue('Golgi');
  });

  it('closes with the browser’s Back, and opens over the same screen with Forward', async () => {
    const view = app.open('/notes/mito');
    const title = await screen.findByRole('textbox', { name: 'Title' });
    await openSettings();

    await act(() => view.router.navigate(-1));

    expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();
    expect(view.path()).toBe('/notes/mito');
    await act(() => view.router.navigate(1));
    await settings();
    expect(view.path()).toBe('/settings');
    expect(title).toBeInTheDocument();
  });

  it('names the browser’s title while it is open, and the screen once it closes', async () => {
    app.open('/notes/mito');
    await titled('Mitochondria');

    await openSettings();
    await titled('Settings');
    await act(() => app.storage.write('updateDocument', app.userId, 'mito', { title: 'Mitochondrion' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title', ...behind })).toHaveValue('Mitochondrion'));
    await titled('Settings');

    await closeSettings();
    await titled('Mitochondrion');
  });

  it('stays open when the note behind it is merged elsewhere, which opens the merged note once it closes', async () => {
    saveConnection(app.db, app.userId, {
      fromNoteId: 'mito',
      toNoteId: 'krebs',
      relation: 'sameIdea',
      madeBy: 'ai',
      confidence: 0.95,
      state: 'toMerge',
    });
    const view = app.open('/notes/mito');
    await screen.findByRole('textbox', { name: 'Title' });
    await openSettings();

    await act(() => app.storage.write('mergeNotes', app.userId, connectionId('mito', 'krebs')));
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(view.path()).toBe('/settings');
    await closeSettings();
    await waitFor(() => expect(view.path()).toBe('/notes/krebs'));
  });

  it('signs out without a warning about text typed in a filter, which isn’t work to lose', async () => {
    app.db.update(content).set({ pendingPush: false }).run();
    const view = app.open('/notes');
    await user.type(await screen.findByRole('searchbox', { name: 'Filter notes' }), 'krebs');
    await openSettings();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(view.path()).toBe('/login'));
  });

  it.each([
    ['note', '/notes/mito', 'Mitochondria', undefined],
    ['page', '/pages/week', 'Week 3', { parentId: null }],
  ])('opens the %s behind it again from the sign-out warning, with the version left unsaved for it since', async (kind, path, title, page) => {
    const view = app.open(path);
    await screen.findByRole('textbox', { name: kind === 'page' ? 'Page title' : 'Title' });
    const content = kind === 'page' ? '{"type":"doc","content":[{"type":"paragraph"}]}' : 'Mine.';
    writeDraft(app.userId, path.split('/')[2]!, {
      editor: 'closed',
      revision: 1,
      text: { title: `${title}, mine`, content },
      bases: [{ title: 'Before', content }],
      mayCreate: false,
      ...(page ? { page } : {}),
    });
    await openSettings();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await user.click(await screen.findByRole('button', { name: `Go to the ${kind}` }));

    expect(await screen.findByRole('button', { name: 'Keep my version' })).toBeInTheDocument();
    expect(view.path()).toBe(path);
  });

  describe('with no room in the browser for drafts', () => {
    beforeEach(() => {
      app.db.update(content).set({ pendingPush: false }).run();
      const setItem = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
        if (key.startsWith('memorylab-')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
    });

    it.each([
      ['/notes/mito', 'Title', 'mito'],
      ['/pages/week', 'Page title', 'week'],
    ])('saves what was just typed at %s before signing out, and asks to send it', async (path, field, id) => {
      const view = app.open(path);
      const title = await screen.findByRole('textbox', { name: field });

      // Typed and left at once, before the pause in typing that saves.
      fireEvent.change(title, { target: { value: 'Just typed' } });
      fireEvent.click(screen.getByRole('link', { name: 'Profile and settings' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

      expect(await screen.findByRole('alertdialog', { name: '1 edit hasn’t reached your account' })).toBeInTheDocument();
      expect(app.stored(id)?.title).toBe('Just typed');
      expect(view.path()).toBe('/settings');
    });

    it.each([
      ['note', '/notes/mito', 'Title', 'mito', 'Mitochondria'],
      ['page', '/pages/week', 'Page title', 'week', 'Week 3'],
    ])('names a %s that can’t be saved, beside Study AI’s text, and leads back to it as it was', async (kind, path, field, id, before) => {
      app.open(path);
      await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
      await user.type(await screen.findByRole('textbox', { name: 'Ask Study AI' }), 'Why?');
      const title = await screen.findByRole('textbox', { name: field });
      const release = app.hold();
      const changed = app.storage.write('updateDocument', app.userId, id, { title: `${before}, elsewhere` });
      fireEvent.change(title, { target: { value: 'Mine' } });
      release();
      await act(() => changed);
      await screen.findByRole('button', { name: 'Keep my version' });
      await openSettings();

      await user.click(screen.getByRole('button', { name: 'Sign out' }));

      const warning = within(await screen.findByRole('alertdialog', { name: '2 things you wrote aren’t saved' }));
      expect(warning.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
        `MineYour changes to the ${kind}`,
        'Study AIWhat you typed or asked there',
      ]);
      await user.click(warning.getByRole('link', { name: 'Mine' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument());
      expect(screen.getByRole('textbox', { name: field })).toBe(title);
      expect(title).toHaveValue('Mine');
      expect(screen.getByRole('button', { name: 'Keep my version' })).toBeInTheDocument();
    });
  });
});

describe('the address /settings', () => {
  it.each(['/settings', '/settings/', '/Settings'])('opens Settings over Home on a direct visit to %s, which closing leaves on screen', async (path) => {
    openApp(path, app.firebase, app.storage);
    await settings();
    expect(currentPath()).toBe(path);
    expect(breadcrumb()).toHaveTextContent('Home');
    const home = screen.getByRole('main', behind).firstElementChild;

    await closeSettings();

    expect(currentPath()).toBe('/');
    expect(screen.getByRole('main').firstElementChild).toBe(home);
  });

  it('is in the address bar while Settings is open, and a reload opens it over the same screen', async () => {
    const first = openApp('/notes/mito', app.firebase, app.storage);
    await screen.findByRole('textbox', { name: 'Title' });
    await openSettings();
    expect(currentPath()).toBe('/settings');
    first.close();

    reloadApp(app.firebase, app.storage);

    await settings();
    expect(currentPath()).toBe('/settings');
    expect(await screen.findByRole('textbox', { name: 'Title', ...behind })).toHaveValue('Mitochondria');
    await closeSettings();
    expect(currentPath()).toBe('/notes/mito');
  });
});
