import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '../auth/AuthProvider';
import type { SignedInUser } from '../auth/services';
import { writeDraft } from '../notes/drafts';
import { keepForm } from '../notes/unsavedForms';
import { signInAccount } from '../storage/accounts';
import { StorageProvider } from '../storage/StorageProvider';
import { saveSuggestion } from '../suggestions/cache';
import { FakeFirebase } from '../test/fakeFirebase';
import { testAuthServices } from '../test/renderApp';
import { testStorage } from '../test/testStorage';
import { deleteAccount, signOut } from './account';
import { accountsLeft, markBack } from './left';
import { SignOutEverywhere } from './SignOutEverywhere';

type Browser = ReturnType<typeof testStorage>;

const text = (title: string) => ({ editor: 'e', revision: 1, text: { title, content: 'Written just before.' }, bases: [], mayCreate: true });

const write: Record<string, (userId: string) => unknown> = {
  'a note': (userId) => writeDraft(userId, 'n1', text('A note')),
  'a page': (userId) => writeDraft(userId, 'p1', { ...text('A page'), page: { parentId: null } }),
  'a flashcard': (userId) => keepForm(userId, 'n1', 'card', { kind: 'flashcard', card: { front: 'Why?', back: 'Because.' } }),
  'extracted notes': (userId) => keepForm(userId, 'p1', 'extracted-notes', { from: 'page', drafts: [{ id: 'd1', title: 'A draft', content: 'x' }] }),
  'a suggested deck': (userId) => saveSuggestion(userId, 'n1', { hash: 'h', deckId: 'cells' }, new Set(['n1'])),
};
const kinds = Object.keys(write);
const writeAll = (userId: string) => kinds.forEach((kind) => write[kind]!(userId));

/** What the browser keeps under the account outside its database. */
const left = (userId: string) => Object.keys(localStorage).filter((key) => key.split('/').includes(encodeURIComponent(userId)));

/** Another tab's writes, which this one hears of only now. */
function arriveLate(userId: string, entries: Record<string, string>) {
  for (const [key, newValue] of Object.entries(entries)) {
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  }
  expect(Object.keys(entries).length).toBeGreaterThan(0);
}

/** Takes away what the browser keeps under the account, as from a tab that can't see it yet. */
function hide(userId: string) {
  const entries = Object.fromEntries(left(userId).map((key) => [key, localStorage.getItem(key)!]));
  for (const key of Object.keys(entries)) localStorage.removeItem(key);
  return entries;
}

function open(browser: Browser = testStorage(), firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true })) {
  let user: SignedInUser | null = null;
  firebase.onUserChanged((next) => (user = next));
  const view = render(
    <StorageProvider storage={browser.storage}>
      <AuthProvider services={testAuthServices(firebase)}>
        <SignOutEverywhere />
      </AuthProvider>
    </StorageProvider>,
  );
  const session = () => ({ storage: browser.storage, user: user!, firebase, contentApiUrl: 'https://content.example' });
  const signIn = (email: string) => act(() => firebase.signInWithCustomToken(firebase.issueCustomToken(email)));
  return { browser, firebase, session, signIn, close: () => view.unmount(), user: () => user };
}

/** Signs an account back in from another tab, whose storage worker lifts its halt. */
const signInElsewhere = (browser: Browser, userId: string) => void signInAccount(browser.db, userId, Date.now(), []);

/** The same browser as a tab sees it that hears of removed accounts only once told, as one the browser froze does. */
function holdRemoved(browser: Browser) {
  const heard: (() => void)[] = [];
  const onRemoved: Browser['storage']['onRemoved'] = (listener) => browser.storage.onRemoved((userId) => heard.push(() => listener(userId)));
  return { browser: { ...browser, storage: { ...browser.storage, onRemoved } }, tell: () => heard.splice(0).forEach((each) => each()) };
}

/** The same browser as a page sees it that is suspended with an answer on its way, which arrives once delivered. */
function holdAnswers(browser: Browser) {
  let held: (() => void)[] = [];
  const read = (async (name: string, ...args: unknown[]) => {
    const answer = await (browser.storage.read as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
    if (name === 'signedOutAccounts') await new Promise<void>((resolve) => held.push(resolve));
    return answer;
  }) as Browser['storage']['read'];
  const deliver = async () => {
    await settle();
    for (const each of held) each();
    held = [];
    await settle();
  };
  return { browser: { ...browser, storage: { ...browser.storage, read } }, deliver, waiting: () => held.length };
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

// Each test is a page of its own, which knows of no account that left.
beforeEach(() => {
  localStorage.clear();
  accountsLeft().forEach(markBack);
});
afterEach(() => localStorage.clear());

describe('signing out', () => {
  it.each(kinds)('leaves nothing of %s written in another tab that this one hears of only afterwards', async (kind) => {
    const app = open();
    const { id } = app.user()!;
    write[kind]!(id);
    const elsewhere = hide(id);
    await act(() => signOut(app.session()));

    arriveLate(id, elsewhere);

    await waitFor(() => expect(left(id)).toEqual([]));
  });

  it.each(kinds)('leaves nothing of %s written while Firebase is still signing out', async (kind) => {
    const app = open();
    const { id } = app.user()!;
    const session = app.session();
    const slow = { signOut: () => new Promise<void>((resolve) => setTimeout(resolve, 20)).then(() => app.firebase.signOut()) };
    const leaving = signOut({ ...session, firebase: slow });
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

    write[kind]!(id);
    await act(() => leaving);

    expect(left(id)).toEqual([]);
  });

  it('in another tab leaves nothing this one writes afterwards, or wrote before', async () => {
    const app = open();
    const { id } = app.user()!;
    writeAll(id);

    await act(() => app.browser.storage.removeAccount(id));
    writeAll(id);
    await settle();

    expect(app.user()).toBeNull();
    expect(left(id)).toEqual([]);
  });

  it('in another tab leaves nothing here, though Firebase told this tab first', async () => {
    const app = open();
    const { id } = app.user()!;
    await act(() => app.firebase.signOut());
    writeAll(id);

    await act(() => app.browser.storage.removeAccount(id));
    await settle();

    expect(left(id)).toEqual([]);
  });

  it('keeps what the account writes in another tab once it signs in again there, before this tab hears of it', async () => {
    const app = open();
    const { id } = app.user()!;
    writeAll(id);
    const elsewhere = hide(id);
    await act(() => signOut(app.session()));
    signInElsewhere(app.browser, id);

    arriveLate(id, elsewhere);
    await settle();

    expect(left(id)).toHaveLength(kinds.length);
  });

  it('elsewhere, heard of only once the account is back and writing in another tab, takes nothing and leaves it signed in', async () => {
    const app = open();
    const { id } = app.user()!;
    const news = holdRemoved(app.browser);
    const late = open(news.browser, app.firebase);
    await act(() => app.browser.storage.removeAccount(id));
    app.close();
    await act(() => app.firebase.signInWithCustomToken(app.firebase.issueCustomToken('ada@example.com')));
    signInElsewhere(app.browser, id);
    writeAll(id);

    act(() => news.tell());
    await settle();

    expect(late.user()?.id).toBe(id);
    expect(left(id)).toHaveLength(kinds.length);
  });

  it.each(['a note', 'a flashcard'])('clears only what it knew of, not %s written since, when the answer that the account left comes late', async (kind) => {
    const browser = testStorage();
    const answers = holdAnswers(browser);
    const app = open(answers.browser);
    const { id } = app.user()!;
    write[kind]!(id);
    const newer = Object.fromEntries(Object.keys(hide(id)).map((key) => [`${key}-newer`, 'Written since.']));
    writeAll(id);
    await answers.deliver();

    await act(() => browser.storage.removeAccount(id));
    await waitFor(() => expect(answers.waiting()).toBeGreaterThan(0));
    signInElsewhere(browser, id);
    for (const [key, value] of Object.entries(newer)) localStorage.setItem(key, value);
    await answers.deliver();
    await settle();

    expect(left(id)).toEqual(Object.keys(newer));
  });

  it('keeps what the same account writes once it signs in again', async () => {
    const app = open();
    const { id } = app.user()!;
    await act(() => signOut(app.session()));
    await app.signIn('ada@example.com');
    await settle();

    writeAll(id);
    await settle();

    expect(left(id)).toHaveLength(kinds.length);
  });
});

it('deleting the account leaves nothing written while it is deleted, or heard of afterwards', async () => {
  const app = open();
  const { id } = app.user()!;
  writeAll(id);
  const elsewhere = hide(id);
  const session = app.session();
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    asked.push(url);
    const known = url === 'https://content.example/account/delete' && init.method === 'POST' && app.firebase.verifyIdToken(new Headers(init.headers).get('X-USER-AUTH') ?? '')?.id === id;
    if (known) writeAll(id);
    return new Response(null, { status: known ? 204 : 404 });
  });

  await act(() => deleteAccount(session));
  expect(asked).toHaveLength(1);
  expect(left(id)).toEqual([]);
  arriveLate(id, elsewhere);

  await waitFor(() => expect(left(id)).toEqual([]));
});

describe('opening v2 after an account signed out', () => {
  async function leftBehind() {
    const app = open();
    const { id } = app.user()!;
    writeAll(id);
    const elsewhere = hide(id);
    await act(() => signOut(app.session()));
    app.close();
    for (const [key, value] of Object.entries(elsewhere)) localStorage.setItem(key, value);
    expect(left(id)).toHaveLength(kinds.length);
    return { id, browser: app.browser, firebase: app.firebase };
  }

  it('clears what it left, with no one signed in', async () => {
    const { id, browser } = await leftBehind();

    open(browser, new FakeFirebase({}));

    await waitFor(() => expect(left(id)).toEqual([]));
  });

  it.each([true, false])('clears what shows up before storage has said who left, once someone is signed in: %s', async (signedIn) => {
    const { id, browser, firebase } = await leftBehind();
    const elsewhere = hide(id);
    if (signedIn) await firebase.signInWithCustomToken(firebase.issueCustomToken('bea@example.com'));
    accountsLeft().forEach(markBack);
    const answers = holdAnswers(browser);
    open(answers.browser, firebase);
    await waitFor(() => expect(answers.waiting()).toBeGreaterThan(0));

    arriveLate(id, elsewhere);
    while (answers.waiting() > 0) await answers.deliver();

    expect(left(id)).toEqual([]);
  });

  it('clears what it left, with someone else signed in, and keeps theirs', async () => {
    const { id, browser, firebase } = await leftBehind();
    const { id: bea } = await firebase.signInWithCustomToken(firebase.issueCustomToken('bea@example.com'));
    writeAll(bea);

    open(browser, firebase);

    await waitFor(() => expect(left(id)).toEqual([]));
    expect(left(bea)).toHaveLength(kinds.length);
  });

  it('clears what it left when the same account signs in again, and keeps what it writes from then on', async () => {
    const { id, browser, firebase } = await leftBehind();
    await firebase.signInWithCustomToken(firebase.issueCustomToken('ada@example.com'));

    open(browser, firebase);

    await waitFor(() => expect(left(id)).toEqual([]));
    await settle();
    writeAll(id);
    expect(left(id)).toHaveLength(kinds.length);
  });

  it('keeps what an account writes that has just signed in again, though another that left is heard of before storage has it back', async () => {
    const { id, browser, firebase } = await leftBehind();
    const elsewhere = hide(id);
    const { id: bea } = await firebase.signInWithCustomToken(firebase.issueCustomToken('bea@example.com'));
    await browser.storage.removeAccount(bea);
    open(browser, firebase);
    await settle();

    arriveLate(id, elsewhere);
    await settle();
    writeAll(bea);

    expect(left(id)).toEqual([]);
    expect(left(bea)).toHaveLength(kinds.length);
  });

  it('keeps what an account wrote whose sign-in was lost without signing out', async () => {
    const browser = testStorage();
    writeAll('ada');

    open(browser, new FakeFirebase({}));
    await settle();

    expect(left('ada')).toHaveLength(kinds.length);
  });
});
