import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ContentDocument } from '@memorylab/core';
import { allNotes, createDocument, createNote, deleteDocument, getDocument, type Database } from '@memorylab/storage';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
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
        <ToastProvider>
          <AuthProvider services={testAuthServices(firebase)}>
            <RouterProvider router={router} />
          </AuthProvider>
        </ToastProvider>
      </StorageProvider>
    </StrictMode>,
  );
  const note = (id: string) => getDocument(db, userId, id);
  const updatesTo = (id: string) => sent.filter((write) => write.name !== 'createNote' && write.args[1] === id).length;
  // As another tab or a sync stores a change to the note.
  const writeElsewhere = (write: () => Promise<unknown>, { answered = true } = {}) =>
    act(async () => {
      const written = write();
      // A held reply doesn't hold the write, nor the reads it makes the screen do.
      await (answered ? written : new Promise((resolve) => setTimeout(resolve, 10)));
    });
  const changeElsewhere = (id: string, changes: { title?: string; content?: string; tags?: string[] }, options?: { answered?: boolean }) =>
    writeElsewhere(() => storage.write('updateDocument', userId, id, changes), options);
  // As sync pushes the note, then pulls the server's copy with these changes.
  const syncElsewhere = async (id: string, changes: Partial<ContentDocument>, options?: { answered?: boolean }) => {
    const pushed = getDocument(db, userId, id)!;
    await writeElsewhere(() => storage.write('storePush', userId, [pushed], []), options);
    await writeElsewhere(() => storage.write('storePull', userId, [{ ...pushed, serverEtag: 'pulled', ...changes }], { token: 'pulled' }), options);
  };
  return { ...view, router, db, storage, userId, note, notes: () => allNotes(db, userId), updatesTo, changeElsewhere, syncElsewhere, ...control };
}

const aNote = (content: string, title = 'Verbs') => (db: Database, userId: string) =>
  createNote(db, userId, 'n1', { title, content, tags: ['spanish'], topicId: null });

// The notes all three apps are tested against: v2, v1's web app and the phone.
const fixtures = resolve(__dirname, '../../../core/fixtures/note-markdown');
const sharedNotes = readdirSync(fixtures)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -'.md'.length), markdown: readFileSync(join(fixtures, file), 'utf8') }));

const editor = () => screen.findByRole('textbox', { name: 'Note' });
// What a closing tab leaves for the next one to save.
const draftTexts = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith('memorylab-draft/'))
    .map((key) => (JSON.parse(localStorage.getItem(key)!) as { text: { content: string } }).text.content);
const status = () => screen.getByRole('status');
const title = () => screen.findByRole('textbox', { name: 'Title' });

async function typeInNote(text: string) {
  const user = userEvent.setup();
  const body = await editor();
  await user.click(body);
  putCaretAtEnd(body.lastElementChild ?? body);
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

  it('opens with a formula right above a link’s address, in the app as any other', async () => {
    openApp('/notes/n1', aNote('Hello there.\n\n$$\n1. One\n$$\n[a]: b\n| --- |'));

    const body = await screen.findByRole('textbox', { name: 'Note' });
    for (const text of ['Hello there.', '1. One', '[a]: b', '| --- |']) expect(body).toHaveTextContent(text);
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });

  it('has its title as the screen’s heading, following it as it is typed', async () => {
    openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();
    await user.type(await title(), ' and nouns');

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Verbs and nouns$/);
  });

  it('is headed New note until a new one is given a title', async () => {
    openApp('/notes/new');
    await title();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^New note$/);
  });

  it('is headed Untitled note once it is saved and its title cleared', async () => {
    const app = openApp('/notes/new');
    const user = userEvent.setup();
    await user.type(await title(), 'Golgi');
    await waitFor(() => expect(app.notes()).toHaveLength(1), saved);
    await waitFor(() => expect(status()).toHaveTextContent('Saved'), saved);

    await user.clear(await title());

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Untitled note$/);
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
    app.refuseNext('saveNoteText');
    const user = await typeInNote('!');
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /^All notes/ }));
    await waitFor(() => expect(app.updatesTo('n1')).toBe(1));
    expect(app.note('n1')?.content).toBe('ser');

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
    app.refuseNext('saveNoteText');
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

describe('a note that is gone', () => {
  it('says it was deleted when a link to it is clicked, and offers Home', async () => {
    const user = userEvent.setup();
    const app = openApp('/notes/n1', (db, userId) => {
      createNote(db, userId, 'n1', { title: 'Punic Wars', content: 'Led by [[n2|Hannibal]]', tags: [], topicId: null });
      createNote(db, userId, 'n2', { title: 'Hannibal', content: 'A general.', tags: [], topicId: null });
      deleteDocument(db, userId, 'n2');
    });

    await user.click(within(await editor()).getByText('Hannibal'));

    const main = within(await screen.findByRole('main'));
    expect(await main.findByRole('heading', { name: 'This note was deleted' })).toBeInTheDocument();
    expect(main.getByText('It was deleted on this device or another one.')).toBeInTheDocument();
    await user.click(main.getByRole('link', { name: 'Go to Home' }));
    expect(app.router.state.location.pathname).toBe('/');
  });

  it('does not say a note was deleted at the address of a deleted deck', async () => {
    openApp('/notes/spanish', (db, userId) => {
      createDocument(db, { id: 'spanish', userId, contentType: 'deck', title: 'Spanish' });
      deleteDocument(db, userId, 'spanish');
    });

    expect(await screen.findByRole('heading', { name: 'This note isn’t here' })).toBeInTheDocument();
  });

  it('says this browser has no note at an address it does not know, until the note syncs', async () => {
    const app = openApp('/notes/n1');
    expect(await screen.findByRole('heading', { name: 'This note isn’t here' })).toBeInTheDocument();

    await act(() =>
      app.storage.write('storePull', app.userId, [
        { id: 'n1', userId: app.userId, contentType: 'note', title: 'Verbs', content: 'ser', createdAt: 1, updatedAt: 1, _deleted: false } as ContentDocument,
      ], { token: 'pulled' }),
    );

    expect(await title()).toHaveValue('Verbs');
  });
});

describe('a note opened and not edited', () => {
  const pastThePause = () => act(() => new Promise((resolve) => setTimeout(resolve, 1000)));

  it.each([
    ['a list', 'Verbs:\n\n- ser\n- estar'],
    ['a code block', '```js\nlet ser;\n```'],
    ['a quote', '> ser y estar'],
    ['a rule', 'ser\n\n---'],
  ])('writes nothing when it ends in %s', async (_, content) => {
    const app = openApp('/notes/n1', aNote(content));
    await editor();

    await pastThePause();
    app.unmount();

    expect(app.updatesTo('n1')).toBe(0);
    expect(app.note('n1')?.content).toBe(content);
    expect(draftTexts()).toEqual([]);
  });

  it.each(sharedNotes)('writes nothing when $name is clicked into', async ({ markdown }) => {
    const app = openApp('/notes/n1', aNote(markdown));
    const user = userEvent.setup();

    await user.click(await editor());
    await pastThePause();
    app.unmount();

    expect(app.updatesTo('n1')).toBe(0);
    expect(app.note('n1')?.content).toBe(markdown);
    expect(draftTexts()).toEqual([]);
  });

  it('saves only what is typed into a list it ends in', async () => {
    const app = openApp('/notes/n1', aNote('- ser\n- estar'));
    const user = userEvent.setup();
    const body = await editor();
    await user.click(body);
    putCaretAtEnd(body.querySelector('li:last-child p')!);

    await user.keyboard('!');

    await waitFor(() => expect(app.note('n1')?.content).toBe('- ser\n- estar!'), saved);
  });

  it('saves what is typed below a list it ends in', async () => {
    const app = openApp('/notes/n1', aNote('- ser\n- estar'));

    await typeInNote('y');

    await waitFor(() => expect(app.note('n1')?.content).toBe('- ser\n- estar\n\ny'), saved);
  });
});

describe('a note’s title', () => {
  it('is not where the cursor starts in a saved note, nor is its text', async () => {
    openApp('/notes/n1', aNote('ser'));

    expect(await title()).not.toHaveFocus();
    expect(await editor()).not.toHaveFocus();
  });

  it('moves the cursor to the start of the text on Enter', async () => {
    const app = openApp('/notes/n1', aNote('ser\n\nestar'));
    const user = userEvent.setup();

    await user.type(await title(), ' and nouns{Enter}');
    await user.keyboard('To be: ');

    await waitFor(() => expect(app.note('n1')).toMatchObject({ title: 'Verbs and nouns', content: 'To be: ser\n\nestar' }), saved);
  });

  it.each([
    ['most browsers', { isComposing: true }],
    ['Safari', { isComposing: false, keyCode: 229 }],
  ])('keeps the cursor when Enter picks a word from an input method, as %s reports it', async (_, reported) => {
    openApp('/notes/n1', aNote('ser'));
    const field = await title();
    await userEvent.setup().click(field);

    fireEvent.keyDown(field, { key: 'Enter', ...reported });

    expect(field).toHaveFocus();
  });
});

describe('text pasted into a note’s title', () => {
  it('can hold a very long run of spaces, which it keeps', async () => {
    openApp('/notes/n1', aNote('ser', 'Verbs'));
    const user = userEvent.setup();
    const field = await title();
    await user.click(field);

    await user.paste(`${' '.repeat(100_000)}and nouns`);

    expect(field).toHaveValue(`Verbs${' '.repeat(100_000)}and nouns`);
  });

  it('has its line breaks turned into spaces, and leaves the cursor after it', async () => {
    const app = openApp('/notes/n1', aNote('ser', 'Verbs and nouns'));
    const user = userEvent.setup();
    const field = (await title()) as HTMLInputElement | HTMLTextAreaElement;
    await user.click(field);
    field.setSelectionRange(5, 5);

    await user.paste(' of being\nin Spanish\n\nand French');
    await user.keyboard('!');

    expect(field).toHaveValue('Verbs of being in Spanish and French! and nouns');
    await waitFor(() => expect(app.note('n1')?.title).toBe('Verbs of being in Spanish and French! and nouns'), saved);
  });
});

const image = () => new File(['png'], 'map.png', { type: 'image/png' });

describe('something pasted into a note’s text', () => {
  async function pasteInto(data: DataTransfer) {
    const app = openApp('/notes/n1', aNote('Rome.'));
    const user = userEvent.setup();
    const body = await editor();
    await user.click(body);
    putCaretAtEnd(body.lastElementChild ?? body);
    await user.paste(data);
    return app;
  }

  it('that holds images puts in its text, and says the images were left out', async () => {
    const app = await pasteInto(
      clipboard({
        html: '<p>Rome fought three wars.</p><img src="https://example.com/x.png" alt="map"><p>Hannibal crossed the Alps.</p>',
        text: 'Rome fought three wars.\nHannibal crossed the Alps.',
      }),
    );

    expect(await screen.findByText('Notes can’t hold images, so only the text was pasted.')).toBeInTheDocument();
    await waitFor(() => expect(app.note('n1')?.content).toContain('Hannibal crossed the Alps.'), saved);
  });

  it('that is an image alone puts nothing in, and says notes can’t hold images', async () => {
    await pasteInto(clipboard({ files: [image()] }));

    expect(await screen.findByText('Notes can’t hold images.')).toBeInTheDocument();
  });

  it('that holds images into a code block puts in its text, and says the images were left out', async () => {
    openApp('/notes/n1', aNote('```\nRome\n```'));
    const user = userEvent.setup();
    const body = await editor();
    await user.click(body);
    putCaretAtEnd(body.querySelector('code')!);

    await user.paste(clipboard({ html: '<p>test<img src="x"></p>', text: 'test' }));

    expect(await screen.findByText('Notes can’t hold images, so only the text was pasted.')).toBeInTheDocument();
  });

  it('whose HTML mentions an image in a comment only says nothing', async () => {
    const app = await pasteInto(clipboard({ html: '<p>test<!-- <img src="x"> --></p>', text: 'test' }));

    await waitFor(() => expect(app.note('n1')?.content).toContain('test'), saved);
    expect(screen.queryByText(/hold images/)).not.toBeInTheDocument();
  });

  it('that holds no image says nothing', async () => {
    const app = await pasteInto(clipboard({ html: '<p>Hannibal crossed the Alps.</p>', text: 'Hannibal crossed the Alps.' }));

    await waitFor(() => expect(app.note('n1')?.content).toContain('Hannibal crossed the Alps.'), saved);
    expect(screen.queryByText(/hold images/)).not.toBeInTheDocument();
  });
});

describe('a new note', () => {
  it.each([
    ['N', (user: UserEvent) => user.keyboard('n')],
    [
      'the New note button',
      (user: UserEvent) => user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /^New note/ })),
    ],
  ])('takes what is typed next as its title, and after Enter as its text, when opened with %s', async (_, open) => {
    const app = openApp('/');
    await screen.findByRole('navigation', { name: 'Main' });
    const user = userEvent.setup();

    await open(user);
    await title();
    await user.keyboard('Krebs cycle{Enter}Makes ATP');

    await waitFor(() => expect(app.notes()).toMatchObject([{ title: 'Krebs cycle', content: 'Makes ATP', captureMethod: 'written' }]), saved);
  });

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

  it('offers Quiz me and its options once created, keeping the caret and the text typed', async () => {
    const app = openApp('/notes/new');
    const user = await typeInNote('Hola');
    await waitFor(() => expect(app.router.state.location.pathname).not.toBe('/notes/new'));
    const id = app.router.state.location.pathname.replace('/notes/', '');

    expect(await screen.findByRole('button', { name: 'Note options' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quiz me' })).toBeEnabled();
    expect(await editor()).toHaveFocus();
    await user.keyboard(' y adiós');
    await waitFor(() => expect(app.note(id)?.content).toBe('Hola y adiós'), saved);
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
    app.refuseNext('saveNoteText');

    await typeInNote('Hola y adiós');

    await waitFor(() => expect(app.notes().map((note) => note.content)).toEqual(['Hola y adiós']), saved);
  });

  it('started in a deck is created in it once storage takes it, after a failed first save', async () => {
    const app = openApp('/notes/new?deck=cells', (db, userId) => createDocument(db, { id: 'cells', userId, contentType: 'deck', title: 'Cells' }));
    app.refuseNext('saveNoteText');

    const user = await typeInNote('R');
    await waitFor(() => expect(app.router.state.location.pathname).not.toBe('/notes/new'));
    await user.keyboard('ibosomes');

    await waitFor(() => expect(app.notes().map((note) => note.topicId)).toEqual(['cells']), saved);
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

describe('a note changed elsewhere while it is open', () => {
  it('shows the change when it has no edits of its own', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await editor();

    await app.changeElsewhere('n1', { title: 'Verbs and nouns', content: 'ser y estar' });

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('ser y estar'));
    expect(await title()).toHaveValue('Verbs and nouns');
    expect(status()).toHaveTextContent('Saved');
  });

  it('shows a change stored after its own save once storage answers that save', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    app.holdReplies();
    await typeInNote('!');
    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'), saved);

    await app.changeElsewhere('n1', { content: 'ser! y estar' }, { answered: false });
    await act(async () => app.releaseReply());

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('ser! y estar'));
    expect(status()).toHaveTextContent('Saved');
  });

  it('shows a copy pulled after its own save once storage answers that save, though the copy is dated earlier', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    app.holdReplies();
    await typeInNote('!');
    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'), saved);

    await app.syncElsewhere('n1', { content: 'ser! y estar', updatedAt: 1 }, { answered: false });
    await act(async () => app.releaseReply());

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('ser! y estar'));
    expect(status()).toHaveTextContent('Saved');
  });

  it('keeps the change in storage after later edits here', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await editor();
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('ser y estar'));

    await typeInNote('!');

    await waitFor(() => expect(app.note('n1')?.content).toBe('ser y estar!'), saved);
  });

  it('does not write over the change when it has edits of its own, and says so', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');

    await app.changeElsewhere('n1', { content: 'ser y estar' });

    expect(await screen.findByRole('alert', {}, saved)).toHaveTextContent(
      'This note was changed somewhere else while you were editing it. Your changes aren’t saved yet.',
    );
    expect(status()).toHaveTextContent('Not saved');
    expect(await editor()).toHaveTextContent('ser!');
    expect(app.note('n1')?.content).toBe('ser y estar');
  });

  it('shows the other version beside your own', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');
    await app.changeElsewhere('n1', { title: 'Verbos', content: 'ser y estar' });
    const user = userEvent.setup();

    await user.click(await screen.findByText('See the other version', {}, saved));

    const other = screen.getByRole('group', { name: 'The other version' });
    expect(other).toHaveTextContent('Verbos');
    expect(other).toHaveTextContent('ser y estar');
  });

  it('saves your version over the other one when you keep yours', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Keep my version' }, saved));

    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(status()).toHaveTextContent('Saved'));
  });

  it('keeps saving its text when only other fields, such as its tags, changed elsewhere', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');

    await app.changeElsewhere('n1', { tags: ['spanish', 'verbs'] });

    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'), saved);
    expect(app.note('n1')?.tags).toEqual(['spanish', 'verbs']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('stays on the other version you used, though a later save of yours was still waiting for its reply', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    app.holdReplies();
    // The change elsewhere is one of them.
    await waitFor(() => expect(app.updatesTo('n1')).toBe(2), saved);
    await user.keyboard('?');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await act(async () => app.releaseReply());

    await user.click(await screen.findByRole('button', { name: 'Use the other version' }));
    await act(async () => app.releaseReply());

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(status()).toHaveTextContent('Saved');
    expect(await editor()).toHaveTextContent('ser y estar');
  });

  it('shows a change stored after you used the other version, while a save from before was still waiting for its reply', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    app.holdReplies();
    // The change elsewhere is one of them.
    await waitFor(() => expect(app.updatesTo('n1')).toBe(2), saved);
    await user.keyboard('?');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await act(async () => app.releaseReply());
    await user.click(await screen.findByRole('button', { name: 'Use the other version' }));

    await app.changeElsewhere('n1', { content: 'ser y estar, y más' }, { answered: false });
    await act(async () => app.releaseReply());

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('ser y estar, y más'));
  });

  it('offers the latest other version, stored while its refused save waited for the reply', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    app.holdReplies();
    // The change elsewhere is one of them.
    await waitFor(() => expect(app.updatesTo('n1')).toBe(2), saved);
    await app.changeElsewhere('n1', { content: 'ser y estar, y más' }, { answered: false });
    const user = userEvent.setup();

    await act(async () => app.releaseReply());
    await user.click(await screen.findByRole('button', { name: 'Use the other version' }));

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note' })).toHaveTextContent('ser y estar, y más'));
  });

  it('saves your version when you keep it, though a later save of yours was still waiting for its reply', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    app.holdReplies();
    // The change elsewhere is one of them.
    await waitFor(() => expect(app.updatesTo('n1')).toBe(2), saved);
    await user.keyboard('?');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await act(async () => app.releaseReply());

    await user.click(await screen.findByRole('button', { name: 'Keep my version' }));
    await act(async () => app.releaseReply());
    await act(async () => app.releaseReply());

    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!?'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(status()).toHaveTextContent('Saved');
  });

  it('keeps a newer edit of yours when an earlier visit to the note, which kept its version, hears back late', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    await screen.findByRole('alert', {}, saved);
    const leave = () =>
      user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /^All notes/ }));
    await leave();
    // Coming back takes up the draft left behind, as a full localStorage refuses the copy.
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    await act(() => app.router.navigate('/notes/n1'));
    app.holdReplies();
    await user.click(await screen.findByRole('button', { name: 'Keep my version' }));
    await waitFor(() => expect(app.note('n1')?.content).toBe('ser!'));
    await leave();
    const sentBefore = app.updatesTo('n1');
    await act(() => app.router.navigate('/notes/n1'));
    // StrictMode runs the restore of the left-behind draft twice, and only the earlier visit's reply stays held.
    await waitFor(() => expect(app.updatesTo('n1')).toBe(sentBefore + 2));
    await act(async () => app.releaseNewestReply());
    await act(async () => app.releaseNewestReply());
    await typeInNote('?');

    await act(async () => app.releaseReply());

    expect(draftTexts()).toEqual(['ser!?']);
  });

  it('shows the other version and saves nothing when you use it', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Use the other version' }, saved));

    expect(await editor()).toHaveTextContent('ser y estar');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(status()).toHaveTextContent('Saved');
    expect(app.note('n1')?.content).toBe('ser y estar');
  });
});

describe('an archived note', () => {
  const archivedNote = (db: Database, userId: string) =>
    createDocument(db, { id: 'n1', userId, contentType: 'note', title: 'Verbs', content: 'ser', isArchived: true });

  it('says it is archived and not revised until it is restored', async () => {
    openApp('/notes/n1', archivedNote);

    expect(await screen.findByText('This note is archived. It doesn’t come up for revision until it’s restored.')).toBeInTheDocument();
  });

  it('is restored by Restore, and stays open', async () => {
    const app = openApp('/notes/n1', archivedNote);
    const user = userEvent.setup();
    await screen.findByText(/This note is archived/);

    await user.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(app.note('n1')?.isArchived).toBe(false));
    await waitFor(() => expect(screen.queryByText(/This note is archived/)).not.toBeInTheDocument());
    expect(app.router.state.location.pathname).toBe('/notes/n1');
  });

  it('says so when it could not be restored, and stays archived', async () => {
    const app = openApp('/notes/n1', archivedNote);
    const user = userEvent.setup();
    await screen.findByText(/This note is archived/);
    app.refuseNext('unarchiveNotes');

    await user.click(screen.getByRole('button', { name: 'Restore' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t restore the note. Try again.');
    expect(app.note('n1')?.isArchived).toBe(true);
  });

  it('stops saying a restore failed once the note is restored from its options', async () => {
    const app = openApp('/notes/n1', archivedNote);
    const user = userEvent.setup();
    await screen.findByText(/This note is archived/);
    app.refuseNext('unarchiveNotes');
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await screen.findByText('Couldn’t restore the note. Try again.');

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Restore note' }));

    await waitFor(() => expect(app.note('n1')?.isArchived).toBe(false));
    await waitFor(() => expect(screen.queryByText('Couldn’t restore the note. Try again.')).not.toBeInTheDocument());
  });

  it('is not said of a note that is not archived', async () => {
    openApp('/notes/n1', aNote('ser'));
    await editor();

    expect(screen.queryByText(/This note is archived/)).not.toBeInTheDocument();
  });
});

describe('a note’s options', () => {
  const tomorrow = () => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
  };

  it('stop revising the note, keeping its text and the rest of its schedule', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();
    const { nextReviewDate: _, ...schedule } = app.note('n1')!.reviewData;

    await user.click(await screen.findByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Stop revising' }));

    await waitFor(() => expect(app.note('n1')?.reviewData).toEqual(schedule));
    expect(await screen.findByText('Not in revision')).toBeInTheDocument();
    expect(app.note('n1')).toMatchObject({ title: 'Verbs', content: 'ser' });
  });

  it('revise a stopped note again from the next day', async () => {
    const app = openApp('/notes/n1', (db, userId) => {
      createDocument(db, { id: 'n1', userId, contentType: 'note', title: 'Verbs', content: 'ser', reviewData: { repetitions: 3 } });
    });
    const user = userEvent.setup();
    expect(await screen.findByText('Not in revision')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Resume revising' }));

    await waitFor(() => expect(app.note('n1')?.reviewData).toEqual({ repetitions: 3, nextReviewDate: tomorrow() }));
    expect(screen.queryByText('Not in revision')).not.toBeInTheDocument();
  });

  it('say so when storage refuses to stop revising the note, which stays in revision', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();
    app.refuseNext('stopRevising');

    await user.click(await screen.findByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Stop revising' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t stop revising the note. Try again.');
    expect(app.note('n1')?.reviewData.nextReviewDate).toEqual(expect.any(String));
    expect(screen.queryByText('Not in revision')).not.toBeInTheDocument();
  });

  it('archive the note, going to All notes with a message naming it, and bring it back with Undo', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive note' }));

    await waitFor(() => expect(app.note('n1')?.isArchived).toBe(true));
    expect(app.router.state.location.pathname).toBe('/notes');
    const message = await screen.findByRole('dialog', { name: 'Verbs archived.' });
    await user.click(within(message).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(app.note('n1')?.isArchived).toBe(false));
    expect(app.note('n1')).toMatchObject({ title: 'Verbs', content: 'ser' });
  });

  it('archive the note with the edit typed just before', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive note' }));

    await waitFor(() => expect(app.note('n1')).toMatchObject({ isArchived: true, content: 'ser!' }));
    await waitFor(() => expect(draftTexts()).toEqual([]));
  });

  it('say so when storage refuses to archive the note, which stays open', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();
    app.refuseNext('archiveNote');

    await user.click(await screen.findByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive note' }));

    expect(await screen.findByText('Couldn’t archive the note. Try again.')).toBeInTheDocument();
    expect(app.router.state.location.pathname).toBe('/notes/n1');
    expect(app.note('n1')?.isArchived).toBeFalsy();
  });

  it('restore an archived note, which stays open', async () => {
    const app = openApp('/notes/n1', (db, userId) =>
      createDocument(db, { id: 'n1', userId, contentType: 'note', title: 'Verbs', content: 'ser', isArchived: true }),
    );
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Note options' }));
    expect(screen.queryByRole('menuitem', { name: 'Archive note' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('menuitem', { name: 'Restore note' }));

    await waitFor(() => expect(app.note('n1')?.isArchived).toBe(false));
    expect(app.router.state.location.pathname).toBe('/notes/n1');
  });

  it('delete the note once you confirm, going to All notes', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Verbs?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete note' }));

    await waitFor(() => expect(app.note('n1')).toBeUndefined());
    expect(app.router.state.location.pathname).toBe('/notes');
  });

  it('delete the note with the edit typed just before, leaving no draft to bring it back', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note…' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete note' }));

    await waitFor(() => expect(app.router.state.location.pathname).toBe('/notes'));
    await waitFor(() => expect(draftTexts()).toEqual([]));
    expect(app.note('n1')).toBeUndefined();
  });

  it('archive nothing while the edit typed just before could not be saved, and say so', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    app.refuseNext('saveNoteText');
    const user = await typeInNote('!');

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive note' }));

    expect(await screen.findByText('Couldn’t save your changes, so the note wasn’t archived. Try again.')).toBeInTheDocument();
    expect(app.router.state.location.pathname).toBe('/notes/n1');
    expect(app.note('n1')?.isArchived).toBeFalsy();
  });

  it('archive nothing while another version of the note waits to be chosen, and say so', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    await screen.findByRole('button', { name: 'Use the other version' }, saved);

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive note' }));

    expect(await screen.findByText('Choose a version of the note before archiving it.')).toBeInTheDocument();
    expect(app.router.state.location.pathname).toBe('/notes/n1');
    expect(app.note('n1')).toMatchObject({ content: 'ser y estar' });
    expect(app.note('n1')?.isArchived).toBeFalsy();
  });

  it('delete the note while another version waits to be chosen, leaving no draft', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = await typeInNote('!');
    await app.changeElsewhere('n1', { content: 'ser y estar' });
    await screen.findByRole('button', { name: 'Use the other version' }, saved);

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note…' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete note' }));

    await waitFor(() => expect(app.router.state.location.pathname).toBe('/notes'));
    expect(draftTexts()).toEqual([]);
    expect(app.note('n1')).toBeUndefined();
  });

  it('delete the note when its last edit could not be saved, leaving no draft', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    app.refuseNext('saveNoteText');
    const user = await typeInNote('!');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await waitFor(() => expect(status()).toHaveTextContent('Not saved yet'));
    app.refuseNext('saveNoteText');

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note…' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete note' }));

    await waitFor(() => expect(app.router.state.location.pathname).toBe('/notes'));
    await waitFor(() => expect(draftTexts()).toEqual([]));
    expect(app.note('n1')).toBeUndefined();
  });

  it('ask to delete the note by the title as typed', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();
    const field = await title();
    app.refuseNext('saveNoteText');
    await user.clear(field);
    await user.type(field, 'Biology');
    await waitFor(() => expect(status()).toHaveTextContent('Not saved yet'), saved);

    await user.click(screen.getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note…' }));

    expect(await screen.findByRole('alertdialog', { name: 'Delete Biology?' })).toBeInTheDocument();
  });

  it('are not offered for a page or a deck opened at a note address', async () => {
    openApp('/notes/p1', (db, userId) => {
      createDocument(db, { id: 'p1', userId, contentType: 'page', title: 'Week 3', content: null, parentId: null });
    });
    await title();

    expect(screen.queryByRole('button', { name: 'Note options' })).not.toBeInTheDocument();
  });

  it('keep the note when deleting it is cancelled', async () => {
    const app = openApp('/notes/n1', aNote('ser'));
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note…' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(app.note('n1')).toMatchObject({ title: 'Verbs', content: 'ser' });
    expect(app.router.state.location.pathname).toBe('/notes/n1');
  });

  it('are not offered for a note not created yet', async () => {
    openApp('/notes/new');
    await editor();

    expect(screen.queryByRole('button', { name: 'Note options' })).not.toBeInTheDocument();
  });
});
