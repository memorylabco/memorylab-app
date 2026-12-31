import { createNote, getDocument, storePush } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { accountsLeft, markBack } from '../account/left';
import { writeDraft, type Draft } from '../notes/drafts';
import { keepForm } from '../notes/unsavedForms';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

const verbs = { title: 'Verbs', content: 'ser', tags: [], topicId: null };

/** Ada signed in, on the screen the profile button opens. */
async function signedIn({ lasting = true } = {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => (userId = user!.id))();
  const browser = testStorage({ lasting });
  const write = (id: string) => act(() => browser.storage.write('createNote', userId, id, { ...verbs, title: id }));
  /** Marks an edit as on the server, as a push does. */
  const send = async (id: string) => {
    const doc = await browser.storage.read('getDocument', userId, id);
    await act(() => browser.storage.write('storePush', userId, [doc!], []));
  };
  const notes = async () => (await browser.storage.read('allNotes', userId)).map((note) => note.id);
  const user = userEvent.setup();
  openApp('/', firebase, browser.storage);
  await user.click(await screen.findByRole('link', { name: 'Profile and settings' }));
  return { firebase, userId, user, write, send, notes, ...browser };
}

/** Records whether a warning ever opened, so a test can tell it never flashed. */
function watchForWarning() {
  const seen = { ever: false };
  const observer = new MutationObserver(() => {
    if (document.querySelector('[role="alertdialog"]')) seen.ever = true;
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return seen;
}

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const warning = () => screen.getByRole('alertdialog');
const signOutButton = () => screen.getByRole('button', { name: 'Sign out' });

beforeEach(() => {
  localStorage.clear();
  // Each test is a page of its own, which knows of no account that left.
  accountsLeft().forEach(markBack);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  closeApps();
  vi.restoreAllMocks();
});

test('with every edit sent, Sign out signs out at once, without a warning, and deletes this browser’s copy', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.send('n1');
  const seen = watchForWarning();

  await app.user.click(signOutButton());

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await screen.findByRole('heading', { name: 'Sign in to Memory Lab' })).toBeInTheDocument();
  expect(screen.queryByText(/was deleted/)).not.toBeInTheDocument();
  expect(seen.ever).toBe(false);
  expect(app.firebase.signedIn).toBeNull();
  expect(await app.notes()).toEqual([]);
});

test('with an edit unsent, Sign out warns first, and Cancel keeps the user signed in with the edit', async () => {
  const app = await signedIn();
  await app.write('n1');

  await app.user.click(signOutButton());

  expect(await within(await screen.findByRole('alertdialog')).findByRole('heading', { name: '1 edit hasn’t reached your account' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent(
    'Signing out deletes this browser’s copy of your notes. Wait a moment and it’ll be sent first, or sign out and lose it.',
  );
  expect(within(warning()).getAllByRole('button').map((button) => button.textContent)).toEqual([
    'Cancel',
    'Sign out anyway',
    'Send it, then sign out',
  ]);

  await app.user.click(within(warning()).getByRole('button', { name: 'Cancel' }));

  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(app.firebase.signedIn).toBe('ada@example.com');
  expect(currentPath()).toBe('/settings');
  expect(await app.notes()).toEqual(['n1']);
});

test('the warning counts every edit not yet sent, and speaks of them as several', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.write('n3');

  await app.user.click(signOutButton());

  expect(await screen.findByRole('heading', { name: '3 edits haven’t reached your account' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('Wait a moment and they’ll be sent first, or sign out and lose them.');
  expect(within(warning()).getByRole('button', { name: 'Send them, then sign out' })).toBeInTheDocument();
});

test('offline, the warning speaks of several unsent edits as several', async () => {
  const app = await signedIn();
  act(() => setOnline(false));
  await app.write('n1');
  await app.write('n2');

  await app.user.click(signOutButton());

  expect(await screen.findByRole('alertdialog')).toHaveTextContent(
    'You’re offline, so they can’t be sent yet. Signing out deletes this browser’s copy of your notes, and these edits with it.',
  );
});

test('sending one edit says it is signed out once that edit is in the account', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.user.click(signOutButton());

  await app.user.click(await screen.findByRole('button', { name: 'Send it, then sign out' }));

  expect(await screen.findByRole('heading', { name: 'Sending 1 edit…' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('0 of 1 sent. You’ll be signed out once it’s in your account.');
});

test('“Sign out anyway” deletes the unsent edit and signs out', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.user.click(signOutButton());

  await app.user.click(await screen.findByRole('button', { name: 'Sign out anyway' }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(app.firebase.signedIn).toBeNull();
  expect(await app.notes()).toEqual([]);
});

test('“Send them, then sign out” shows how many have been sent, and signs out once all of them reach the server', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.user.click(signOutButton());

  await app.user.click(await screen.findByRole('button', { name: 'Send them, then sign out' }));

  expect(await screen.findByRole('heading', { name: 'Sending 2 edits…' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('0 of 2 sent. You’ll be signed out once they’re all in your account.');

  await app.send('n1');

  await waitFor(() => expect(warning()).toHaveTextContent('1 of 2 sent.'));
  expect(app.firebase.signedIn).toBe('ada@example.com');

  await app.send('n2');

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(app.firebase.signedIn).toBeNull();
  expect(await app.notes()).toEqual([]);
});

test('offline, the warning offers to wait for a connection, and signs out once back online and sent', async () => {
  const app = await signedIn();
  act(() => setOnline(false));
  await app.write('n1');
  await app.user.click(signOutButton());

  expect(await screen.findByRole('alertdialog')).toHaveTextContent(
    'You’re offline, so it can’t be sent yet. Signing out deletes this browser’s copy of your notes, and this edit with it.',
  );
  expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument();

  await app.user.click(screen.getByRole('button', { name: 'Wait for a connection' }));

  expect(await screen.findByRole('heading', { name: 'Waiting for a connection…' })).toBeInTheDocument();
  expect(warning()).toHaveTextContent('You’ll be signed out once you’re back online and your 1 edit has been sent.');

  act(() => setOnline(true));
  expect(await screen.findByRole('heading', { name: 'Sending 1 edit…' })).toBeInTheDocument();
  await app.send('n1');

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(await app.notes()).toEqual([]);
});

test('“Stay signed in” while waiting gives up: the edit reaching the server afterwards leaves the user signed in', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.user.click(signOutButton());
  await app.user.click(await screen.findByRole('button', { name: 'Send it, then sign out' }));
  await screen.findByRole('heading', { name: 'Sending 1 edit…' });

  await app.user.click(screen.getByRole('button', { name: 'Stay signed in' }));

  expect(await screen.findByRole('heading', { name: '1 edit hasn’t reached your account' })).toBeInTheDocument();
  await app.send('n1');
  await wait(200);
  expect(app.firebase.signedIn).toBe('ada@example.com');
  expect(currentPath()).toBe('/settings');
  expect(await app.notes()).toEqual(['n1']);
});

test('in a browser that keeps no lasting storage, Sign out signs out, as there is no copy to delete', async () => {
  const app = await signedIn({ lasting: false });

  await app.user.click(signOutButton());

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(app.firebase.signedIn).toBeNull();
});

test('an edit made while waiting joins the total, and the count of those sent never goes back', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.write('n3');
  await app.user.click(signOutButton());
  await app.user.click(await screen.findByRole('button', { name: 'Send them, then sign out' }));
  await app.send('n1');
  await app.send('n2');
  await waitFor(() => expect(warning()).toHaveTextContent('2 of 3 sent.'));

  await app.write('n4');

  await waitFor(() => expect(warning()).toHaveTextContent('2 of 4 sent.'));
  expect(screen.getByRole('heading', { name: 'Sending 4 edits…' })).toBeInTheDocument();
});

test('an edit sent and another made at the same moment both count while waiting', async () => {
  const app = await signedIn();
  await app.write('n1');
  await app.write('n2');
  await app.write('n3');
  await app.user.click(signOutButton());
  await app.user.click(await screen.findByRole('button', { name: 'Send them, then sign out' }));
  await app.send('n1');
  await waitFor(() => expect(warning()).toHaveTextContent('1 of 3 sent.'));

  // Both land before the screen reads again, so it sees them in one read.
  storePush(app.db, app.userId, [getDocument(app.db, app.userId, 'n2')!], []);
  createNote(app.db, app.userId, 'n4', { ...verbs, title: 'n4' });
  await act(() => app.storage.write('storePush', app.userId, [], []));

  await waitFor(() => expect(warning()).toHaveTextContent('2 of 4 sent.'));
});

const warned = async (heading: string) => {
  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  return within(warning());
};
const rows = () => within(warning()).getAllByRole('listitem').map((row) => row.textContent);

const mine = (title: string, fields: Partial<Draft> = {}): Draft => ({
  editor: 'e',
  revision: 1,
  text: { title, content: 'Mine.' },
  bases: [{ title, content: 'As it was.' }],
  mayCreate: false,
  ...fields,
});

/** Ada with a note and a page, everything of theirs sent. */
async function allSent() {
  const app = await signedIn();
  await app.write('krebs');
  await app.send('krebs');
  await act(() =>
    app.storage.write('createDocument', { id: 'week', userId: app.userId, contentType: 'page', title: 'Week 3', content: { type: 'doc', content: [{ type: 'paragraph' }] } }),
  );
  await app.send('week');
  return app;
}

test('a version of a note that isn’t saved, as it was changed elsewhere, is named before signing out, which it stops', async () => {
  const app = await allSent();
  writeDraft(app.userId, 'krebs', mine('krebs'));

  await app.user.click(signOutButton());

  await warned('1 thing you wrote isn’t saved');
  expect(warning()).toHaveTextContent('Signing out deletes it. To keep it, open it and save it.');
  expect(rows()).toEqual(['krebsYour changes to the note']);
  expect(within(warning()).getAllByRole('button').map((button) => button.textContent)).toEqual(['Cancel', 'Sign out anyway', 'Go to the note']);
  expect(app.firebase.signedIn).toBe('ada@example.com');

  await app.user.click(within(warning()).getByRole('button', { name: 'Go to the note' }));

  await waitFor(() => expect(currentPath()).toBe('/notes/krebs'));
  expect(await screen.findByText(/This note was changed somewhere else/)).toBeInTheDocument();
});

test.each([
  ['a flashcard', 'krebs', 'card', { kind: 'flashcard', card: { front: 'Why?', back: '', hint: '' } }, '1 thing you wrote isn’t saved', 'krebsA flashcard'],
  ['a cloze', 'krebs', 'card', { kind: 'cloze', card: { title: '', text: 'It runs in the {{matrix}}' } }, '1 thing you wrote isn’t saved', 'krebsA cloze card'],
  [
    'drafts from a page',
    'week',
    'extracted-notes',
    { from: 'page', drafts: [{ id: 'd1', title: 'One', content: 'x' }, { id: 'd2', title: 'Two', content: 'y' }] },
    '2 things you wrote aren’t saved',
    'Week 32 draft notes',
  ],
] as const)('%s left half done is named before signing out', async (_what, id, form, value, heading, row) => {
  const app = await allSent();
  keepForm(app.userId, id, form, value);

  await app.user.click(signOutButton());

  await warned(heading);
  expect(rows()).toEqual([row]);
});

test('what was typed in Study AI is named before signing out', async () => {
  const app = await allSent();
  await app.user.click(screen.getByRole('button', { name: 'Close' }));
  await app.user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
  await app.user.type(await screen.findByRole('textbox', { name: 'Ask Study AI' }), 'Why cristae?');
  await app.user.click(screen.getByRole('link', { name: 'Profile and settings' }));

  await app.user.click(signOutButton());

  await warned('1 thing you wrote isn’t saved');
  expect(rows()).toEqual(['Study AIWhat you typed or asked there']);
  expect(warning()).toHaveTextContent('Signing out deletes it. To keep it, go back to Study AI.');
});

test('several things not saved are each listed with a link, beside the edits not yet sent', async () => {
  const app = await allSent();
  writeDraft(app.userId, 'krebs', mine('krebs'));
  writeDraft(app.userId, 'week', mine('Week 3', { text: { title: 'Week 3', content: '{"type":"doc","content":[]}' }, page: { parentId: null } }));
  keepForm(app.userId, 'krebs', 'card', { kind: 'flashcard', card: { front: 'Why?', back: '', hint: '' } });
  await app.write('n2');

  await app.user.click(signOutButton());

  const dialog = await warned('3 things you wrote aren’t saved');
  expect(warning()).toHaveTextContent('Signing out deletes them. To keep them, open each one and save it. 1 edit hasn’t reached your account yet either.');
  expect(rows()).toEqual(['krebsYour changes to the note', 'krebsA flashcard', 'Week 3Your changes to the page']);
  expect(dialog.getAllByRole('button').map((button) => button.textContent)).toEqual(['Cancel', 'Sign out anyway']);

  await app.user.click(dialog.getByRole('link', { name: 'Week 3' }));

  await waitFor(() => expect(currentPath()).toBe('/pages/week'));
});

test('“Send it, then sign out” doesn’t sign out while something isn’t saved, though every edit has been sent', async () => {
  const app = await allSent();
  await app.write('n2');
  await app.user.click(signOutButton());
  await app.user.click(await screen.findByRole('button', { name: 'Send it, then sign out' }));
  await screen.findByRole('heading', { name: 'Sending 1 edit…' });
  // As from another tab, while this one waits.
  keepForm(app.userId, 'krebs', 'card', { kind: 'flashcard', card: { front: 'Why?', back: '', hint: '' } });

  await app.send('n2');

  await warned('1 thing you wrote isn’t saved');
  expect(rows()).toEqual(['krebsA flashcard']);
  expect(app.firebase.signedIn).toBe('ada@example.com');
  expect(await app.notes()).toContain('krebs');
});

test('“Sign out anyway” leaves nothing of what wasn’t saved', async () => {
  const app = await allSent();
  writeDraft(app.userId, 'krebs', mine('krebs'));
  keepForm(app.userId, 'krebs', 'card', { kind: 'flashcard', card: { front: 'Why?', back: '', hint: '' } });
  await app.user.click(signOutButton());

  await app.user.click(await screen.findByRole('button', { name: 'Sign out anyway' }));

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(Object.keys(localStorage).filter((key) => key.includes(encodeURIComponent(app.userId)))).toEqual([]);
});

/** Moves what this page wrote so far to another tab's keys, as though that tab had written it. */
function asAnotherTab() {
  for (const key of Object.keys(localStorage).filter((key) => /^memorylab-(draft|form)\//.test(key))) {
    const value = localStorage.getItem(key)!;
    localStorage.removeItem(key);
    localStorage.setItem(key.replace(/[^/]*$/, `other-${crypto.randomUUID()}`), value);
  }
}

const half = { kind: 'flashcard', card: { front: 'Why?', back: '', hint: '' } };

test.each([
  ['an empty flashcard', { kind: 'flashcard', card: { front: '', back: '', hint: '' } }, ['krebsA flashcard']],
  ['the same flashcard', half, ['krebsA flashcard']],
  ['another flashcard', { kind: 'flashcard', card: { front: 'How?', back: '', hint: '' } }, ['krebs2 flashcards']],
  ['a cloze', { kind: 'cloze', card: { title: '', text: 'It runs' } }, ['krebsA cloze card', 'krebsA flashcard']],
])('a half-written flashcard in one tab is named though a newer tab has %s on the same note', async (_what, newer, expected) => {
  const app = await allSent();
  keepForm(app.userId, 'krebs', 'card', half);
  asAnotherTab();
  await wait(5);
  keepForm(app.userId, 'krebs', 'card', newer);

  await app.user.click(signOutButton());

  await screen.findByRole('alertdialog');
  expect(rows().sort()).toEqual(expected);
});

test.each(['before', 'after'])('a version in conflict in one tab is named though another tab, read %s it, has a draft that is stored', async (order) => {
  const app = await allSent();
  const conflict = () => writeDraft(app.userId, 'krebs', mine('krebs'));
  const stored = () => writeDraft(app.userId, 'krebs', mine('krebs', { text: { title: 'krebs', content: 'ser' } }));
  (order === 'after' ? conflict : stored)();
  asAnotherTab();
  (order === 'after' ? stored : conflict)();
  asAnotherTab();

  await app.user.click(signOutButton());

  await warned('1 thing you wrote isn’t saved');
  expect(rows()).toEqual(['krebsYour changes to the note']);
});

test('draft notes sent to be saved count only while they aren’t stored', async () => {
  const app = await allSent();
  const draft = (id: string) => ({ id, title: id, content: 'x', submitted: true });
  await act(() => app.storage.write('saveExtractedNotes', app.userId, 'week', [{ id: 'd1', title: 'd1', content: 'x' }, { id: 'd2', title: 'd2', content: 'x' }]));
  await app.send('d1');
  await app.send('d2');
  await act(() => app.storage.write('deleteDocument', app.userId, 'd2'));
  keepForm(app.userId, 'week', 'extracted-notes', { from: 'page', drafts: [draft('d1'), draft('d2'), draft('d3')] });

  await app.user.click(signOutButton());

  await warned('1 thing you wrote isn’t saved');
  expect(rows()).toEqual(['Week 31 draft note']);
});

test('draft notes all stored since they were sent to be saved stop nothing', async () => {
  const app = await allSent();
  await act(() => app.storage.write('saveExtractedNotes', app.userId, 'week', [{ id: 'd1', title: 'd1', content: 'x' }]));
  await app.send('d1');
  keepForm(app.userId, 'week', 'extracted-notes', { from: 'page', drafts: [{ id: 'd1', title: 'd1', content: 'x', submitted: true }] });
  const seen = watchForWarning();

  await app.user.click(signOutButton());

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(seen.ever).toBe(false);
});

test('a draft whose text is stored and an empty card stop nothing', async () => {
  const app = await allSent();
  writeDraft(app.userId, 'krebs', mine('krebs', { text: { title: 'krebs', content: 'ser' } }));
  keepForm(app.userId, 'krebs', 'card', { kind: 'flashcard', card: { front: ' ', back: '', hint: '' } });
  const seen = watchForWarning();

  await app.user.click(signOutButton());

  await waitFor(() => expect(currentPath()).toBe('/login'));
  expect(seen.ever).toBe(false);
});

test('an edit still only in its draft is saved first, and then counts as one to send', async () => {
  const app = await allSent();
  writeDraft(app.userId, 'krebs', mine('krebs', { bases: [{ title: 'krebs', content: 'ser' }] }));

  await app.user.click(signOutButton());

  expect(await screen.findByRole('heading', { name: '1 edit hasn’t reached your account' })).toBeInTheDocument();
  expect((await app.storage.read('getDocument', app.userId, 'krebs'))?.content).toBe('Mine.');
});
