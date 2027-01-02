import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { installChrome } from '../test/fakeChrome';
import { fakeContentApi } from '../test/fakeContentApi';
import { idToken } from './session';
import { askToSignIn as ask } from './signIn';

const webApp = 'https://app.example';
const contentApi = 'https://api.example/api';
const minutes = 60_000;
const hours = 60 * minutes;

let browser: ReturnType<typeof installChrome>;
let api: ReturnType<typeof fakeContentApi>;

beforeEach(async () => {
  vi.stubEnv('VITE_WEB_APP_URL', webApp);
  vi.stubEnv('VITE_CONTENT_API_URL', contentApi);
  vi.useFakeTimers({ toFake: ['Date'] });
  browser = installChrome();
  api = fakeContentApi(contentApi);
  await startWorker();
});

async function startWorker() {
  browser.stopWorker();
  vi.resetModules();
  await import('../background');
}

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const signUp = () => screen.findByRole('button', { name: 'Agree and sign up to start saving' });
const revise = () => screen.findByRole('link', { name: 'Revise' });

// Presses Sign up, and gives the page it opened.
async function askToSignIn() {
  fireEvent.click(await signUp());
  await waitFor(() => expect(browser.openedTabs).not.toEqual([]));
  const url = browser.openedTabs.at(-1)!;
  return { url, state: new URL(url).searchParams.get('state')! };
}

const send = (url: string, message: object) => browser.sendFrom({ url, origin: new URL(url).origin }, { type: 'SIGN_IN', ...message });
const answer = (url: string, message: object) => act(() => send(url, message));

async function signIn(email = 'ada@example.com') {
  const { url, state } = await askToSignIn();
  expect(await answer(url, { state, token: api.webTokenFor(email) })).toEqual({ signedIn: true });
  await revise();
}

describe('signing in', () => {
  it.each(['Agree and sign up to start saving', 'I have an account: agree and sign in'])('opens the web app’s sign-in page from "%s"', async (name) => {
    render(<Home />);

    fireEvent.click(await screen.findByRole('button', { name }));

    await waitFor(() => expect(browser.openedTabs).toHaveLength(1));
    const page = new URL(browser.openedTabs[0]!);
    expect(page.origin + page.pathname).toBe(`${webApp}/auth`);
    expect(page.searchParams.get('extensionAuth')).toBe('true');
    expect(page.searchParams.get('state')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('signs the open panel in as the account the page signed in', async () => {
    render(<Home />);

    await signIn('ada@example.com');

    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Agree and sign up to start saving' })).not.toBeInTheDocument();
    expect(await idToken()).toMatch(/^token-/);
  });

  it('takes the answer after Chrome restarted, as an emailed link can be opened then', async () => {
    render(<Home />);
    const { url, state } = await askToSignIn();
    await startWorker();

    expect(await answer(url, { state, token: api.webTokenFor('ada@example.com') })).toEqual({ signedIn: true });

    expect(await revise()).toBeInTheDocument();
  });

  it('takes an answer from either tab when Sign up was pressed twice', async () => {
    render(<Home />);
    const first = await askToSignIn();
    await askToSignIn();

    expect(await answer(first.url, { state: first.state, token: api.webTokenFor('ada@example.com') })).toEqual({ signedIn: true });
  });

  it('tells the page whether it waits for a sign-in, which doesn’t use the request up', async () => {
    render(<Home />);
    const { url, state } = await askToSignIn();
    const isWaiting = (asked: string) => browser.sendFrom({ url }, { type: 'IS_WAITING', state: asked });

    expect(await isWaiting(crypto.randomUUID())).toEqual({ waiting: false });
    expect(await isWaiting(state)).toEqual({ waiting: true });

    expect(await answer(url, { state, token: api.webTokenFor('ada@example.com') })).toEqual({ signedIn: true });
    expect(await isWaiting(state)).toEqual({ waiting: false });
  });

  it('goes by the last request when Sign up is pressed again while an answer is checked', async () => {
    render(<Home />);
    const first = await askToSignIn();
    const release = api.hold();
    const firstAnswer = send(first.url, { state: first.state, token: api.webTokenFor('ada@example.com') });
    await waitFor(() => expect(api.requests).toHaveLength(1));
    fireEvent.click(await signUp());
    await waitFor(() => expect(browser.openedTabs).toHaveLength(2));
    const second = browser.openedTabs[1]!;
    const secondAnswer = send(second, { state: new URL(second).searchParams.get('state'), token: api.webTokenFor('grace@example.com') });
    release();

    expect(await firstAnswer).toEqual({ signedIn: false });
    expect(await secondAnswer).toEqual({ signedIn: true });
    expect(await screen.findByText('grace@example.com')).toBeInTheDocument();
  });

  it.each([
    ['closes the tab it opened', 101, [101]],
    ['leaves open a tab it didn’t open, as where someone reads their mail', 7, []],
  ])('%s, once the page has said that the person is signed in', async (_what, tab, closed) => {
    render(<Home />);
    const { url, state } = await askToSignIn();
    const from = { url, tab: { id: tab } };
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    await browser.sendFrom(from, { type: 'SIGN_IN', state: 'another', token: 'web-0' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(browser.closedTabs).toEqual([]);

    await browser.sendFrom(from, { type: 'SIGN_IN', state, token: api.webTokenFor('ada@example.com') });
    expect(browser.closedTabs).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(browser.closedTabs).toEqual(closed);
  });

  it.each(['while the answer is checked', 'after it'])('leaves the tab open when the person goes on to another page in it %s', async (when) => {
    render(<Home />);
    const { url, state } = await askToSignIn();
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const release = api.hold();
    const replied = browser.sendFrom({ url, tab: { id: 101 } }, { type: 'SIGN_IN', state, token: api.webTokenFor('ada@example.com') });
    await vi.waitFor(() => expect(api.requests).toHaveLength(1));

    if (when === 'while the answer is checked') browser.leavePage(101);
    release();
    await replied;
    if (when === 'after it') browser.leavePage(101);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(browser.closedTabs).toEqual([]);
  });

  it('tells the page it isn’t signed in when the content API can’t be reached', async () => {
    render(<Home />);
    const { url, state } = await askToSignIn();
    api.offline = true;

    expect(await answer(url, { state, token: api.webTokenFor('ada@example.com') })).toEqual({ signedIn: false });

    expect(await signUp()).toBeInTheDocument();
  });
});

describe('who may sign the extension in', () => {
  const token = () => api.webTokenFor('mallory@example.com');

  async function expectStillSignedOut() {
    expect(api.requests).toEqual([]);
    await expect(idToken()).rejects.toThrow();
    expect(await signUp()).toBeInTheDocument();
  }

  it.each([
    ['another site', 'https://evil.example/auth'],
    ['a site whose address starts like the web app’s', 'https://app.example.evil.example/auth'],
    ['the web app’s address without encryption', 'http://app.example/auth'],
    ['another page of the web app', 'https://app.example/notes'],
    ['a page whose address starts like the sign-in page’s', 'https://app.example/authors'],
  ])('ignores %s, even with the right state', async (_who, page) => {
    render(<Home />);
    const { state } = await askToSignIn();

    expect(await answer(page, { state, token: token() })).toBeUndefined();

    await expectStillSignedOut();
  });

  it('ignores another extension', async () => {
    render(<Home />);
    const { state } = await askToSignIn();

    expect(await browser.sendFrom({ id: 'another' }, { type: 'SIGN_IN', state, token: token() })).toBeUndefined();

    await expectStillSignedOut();
  });

  it('refuses a sign-in nobody asked for', async () => {
    render(<Home />);

    expect(await answer(`${webApp}/auth`, { state: crypto.randomUUID(), token: token() })).toEqual({ signedIn: false });
    expect(await answer(`${webApp}/auth`, { token: token() })).toEqual({ signedIn: false });

    await expectStillSignedOut();
  });

  it('refuses a sign-in for another request than the one it made', async () => {
    render(<Home />);
    const { url } = await askToSignIn();

    expect(await answer(url, { state: crypto.randomUUID(), token: token() })).toEqual({ signedIn: false });

    await expectStillSignedOut();
  });

  it('refuses an answer that comes more than an hour later', async () => {
    render(<Home />);
    const { url, state } = await askToSignIn();
    later(61 * minutes);

    expect(await answer(url, { state, token: token() })).toEqual({ signedIn: false });

    await expectStillSignedOut();
  });

  it('gives an hour again when Sign up is pressed again', async () => {
    render(<Home />);
    const { url, state } = await askToSignIn();
    later(59 * minutes);
    fireEvent.click(await signUp());
    await waitFor(() => expect(browser.openedTabs).toHaveLength(2));
    later(59 * minutes);

    expect(await answer(url, { state, token: token() })).toEqual({ signedIn: true });
  });

  it('takes one answer to each request', async () => {
    render(<Home />);
    await signIn('ada@example.com');
    const { searchParams, href } = new URL(browser.openedTabs[0]!);

    expect(await answer(href, { state: searchParams.get('state'), token: token() })).toEqual({ signedIn: false });

    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
  });
});

describe('staying signed in', () => {
  beforeEach(async () => {
    const { unmount } = render(<Home />);
    await signIn();
    unmount();
  });

  it('keeps its token until five minutes before it ends, then gets another', async () => {
    const first = await idToken();
    later(54 * minutes);
    expect(await idToken()).toBe(first);

    later(2 * minutes);
    const second = await idToken();

    expect(second).not.toBe(first);
    later(54 * minutes);
    expect(await idToken()).toBe(second);
  });

  it('gets another token when asked to, as after the content API refused one', async () => {
    const first = await idToken();

    expect(await idToken(true)).not.toBe(first);
  });

  it('is still signed in when Chrome opens again days later', async () => {
    later(72 * hours);
    await startWorker();

    render(<Home />);

    expect(await revise()).toBeInTheDocument();
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
  });

  it('shows the signed-out panel once the session has ended', async () => {
    later(2 * hours);
    api.endSessions();

    render(<Home />);

    expect(await signUp()).toBeInTheDocument();
    await expect(idToken()).rejects.toThrow();
  });

  it('stays signed in while the content API can’t be reached', async () => {
    later(2 * hours);
    api.offline = true;
    await expect(idToken()).rejects.toThrow();
    render(<Home />);
    expect(await revise()).toBeInTheDocument();

    api.offline = false;

    expect(await idToken()).toMatch(/^token-/);
  });
});

describe('signing out', () => {
  const signOut = () => fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

  it('forgets the session, and tells no server, so the web app stays signed in', async () => {
    render(<Home />);
    await signIn();
    const requests = [...api.requests];

    signOut();

    expect(await signUp()).toBeInTheDocument();
    expect([...browser.stored]).toEqual([]);
    expect(api.requests).toEqual(requests);
    await expect(idToken()).rejects.toThrow();
  });

  it.each([
    ['after', false],
    ['during', true],
  ])('ends a request still open, whose answer comes %s signing out', async (_when, answered) => {
    render(<Home />);
    await signIn();
    await ask();
    const url = browser.openedTabs.at(-1)!;
    const message = { state: new URL(url).searchParams.get('state'), token: api.webTokenFor('ada@example.com') };
    const requests = api.requests.length;
    const release = api.hold();
    const early = answered && send(url, message);
    if (answered) await waitFor(() => expect(api.requests).toHaveLength(requests + 1));

    signOut();
    await signUp();
    release();

    expect(await (early || send(url, message))).toEqual({ signedIn: false });
    expect([...browser.stored]).toEqual([]);
  });

  it('stays signed out when a new token arrives afterwards', async () => {
    render(<Home />);
    await signIn();
    const release = api.hold();
    const asked = idToken(true);
    await waitFor(() => expect(api.requests.at(-1)).toContain('/refresh'));

    signOut();
    await signUp();
    release();

    await expect(asked).rejects.toThrow();
    expect([...browser.stored]).toEqual([]);
  });
});
