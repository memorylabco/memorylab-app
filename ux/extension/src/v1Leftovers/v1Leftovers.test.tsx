import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { installChrome } from '../test/fakeChrome';
import { fakeContentApi } from '../test/fakeContentApi';
import { guest, leftBy1213, noDatabases } from '../test/v1Extension';

const ada = 'user-ada@example.com';
const everything = ['Economics', 'Opportunity cost', 'Sunk cost', 'Week 1 reading'];
const oldSession = ['token', 'refreshToken', 'user', 'isAnonymous', 'anonymousUserId'];

let browser: ReturnType<typeof installChrome>;
let api: ReturnType<typeof fakeContentApi>;

beforeEach(() => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  vi.stubEnv('VITE_CONTENT_API_URL', 'https://api.example/api');
  browser = installChrome();
  api = fakeContentApi('https://api.example/api');
});

async function signIn(email = 'ada@example.com') {
  await screen.findAllByRole('button', { name: 'I have an account: agree and sign in' });
  await act(() => chrome.storage.local.set({ agreed: true, session: api.signIn(email) }));
}
const signOut = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await screen.findByRole('button', { name: 'Agree and sign up to start saving' });
};
const heading = (name: string | RegExp) => screen.findByRole('heading', { name });
const offer = () => screen.findByRole('region', { name: /from the old Memory Lab$/ });
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const add = () => press(/^Add \d/);
const link = { name: 'Notes from the old Memory Lab' };
const saved = (titles = api.notes().filter(({ _deleted }) => !_deleted)) => titles.flatMap(({ title }) => title ?? []).sort();
const savedNote = (title: string) => api.notes().find((note) => note.title === title)!;
const oldSessionLeft = () => oldSession.filter((key) => browser.stored.has(key));
/** Waits for what the panel does by itself as it opens. */
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));

describe('signed out after the update', () => {
  it('counts the notes and pages a guest left, beside signing up and in, and sends nothing', async () => {
    const v1 = await leftBy1213(browser);

    render(<Home />);

    await heading('Sign in to keep your 2 notes and 1 page');
    expect(screen.getByRole('button', { name: 'Agree and sign up to start saving' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'I have an account: agree and sign in' })).toBeVisible();
    await settled();
    expect(api.requests).toEqual([]);
    expect(await v1.titles()).toEqual(everything);
  });

  it('counts those of a guest who was signing in to an account when the update came', async () => {
    await leftBy1213(browser);
    browser.stored.set('anonymousUserId', guest);
    browser.stored.set('isAnonymous', false);
    browser.stored.set('user', { id: ada, email: 'ada@example.com' });

    render(<Home />);

    await heading('Sign in to keep your 2 notes and 1 page');
  });

  it('counts those of a guest from before 1.2.13 noted who was one', async () => {
    await leftBy1213(browser);
    browser.stored.delete('isAnonymous');

    render(<Home />);

    await heading('Sign in to keep your 2 notes and 1 page');
  });

  it.each<[string, () => Promise<unknown>]>([
    ['1.2.13 was never opened', async () => noDatabases()],
    [
      'only deleted notes are left',
      async () => {
        const v1 = await leftBy1213(browser);
        for (const title of ['Opportunity cost', 'Sunk cost', 'Week 1 reading']) await v1.change(title, { _deleted: '1' });
      },
    ],
    ['the notes are an account’s', async () => (await leftBy1213(browser)).belongsTo(ada)],
  ])('asks as usual where %s', async (_, leave) => {
    await leave();

    render(<Home />);

    await heading('Sign up to remember what you save');
    await settled();
    expect(screen.queryByRole('heading', { name: /^Sign in to keep/ })).toBeNull();
  });
});

describe('a guest’s notes, once someone has signed in', () => {
  async function asked(email?: string) {
    const v1 = await leftBy1213(browser);
    const view = render(<Home />);
    await signIn(email);
    await offer();
    return { v1, ...view };
  }

  it('are offered to the account, which is named, with how many there are and their titles, and stay until someone answers', async () => {
    const { v1 } = await asked();

    expect(screen.getByRole('heading', { name: 'Notes and pages from the old Memory Lab' })).toBeVisible();
    const question = within(await offer());
    expect(question.getByText(/2 notes and 1 page/, { selector: 'p' })).toHaveTextContent('ada@example.com');
    expect(question.getAllByRole('listitem').map(({ textContent }) => textContent).sort()).toEqual(['Opportunity cost', 'Sunk cost', 'Week 1 reading']);
    expect(question.getByRole('button', { name: 'Add 2 notes and 1 page' })).toBeVisible();
    await settled();
    expect(api.requests).toEqual([]);
    expect(await v1.titles()).toEqual(everything);
    expect(oldSessionLeft()).toEqual(['token', 'refreshToken', 'user', 'isAnonymous']);
  });

  it('are shown by three titles where there are more, with one for a note that has none', async () => {
    const v1 = await leftBy1213(browser);
    const later = Date.now();
    await v1.write({ id: 'untitled', userId: guest, contentType: 'note', title: ' ', updatedAt: later + 2 });
    await v1.write({ id: 'newest', userId: guest, contentType: 'note', title: 'Newest', updatedAt: later + 1 });
    render(<Home />);

    await signIn();

    const lines = within(await offer()).getAllByRole('listitem').map(({ textContent }) => textContent);
    expect(lines).toHaveLength(4);
    expect(lines.slice(0, 2)).toEqual(['Untitled note', 'Newest']);
    expect(lines[3]).toBe('and 2 more');
  });

  it('stay here after Not now, which isn’t asked again until the person asks for them in the panel', async () => {
    const { v1 } = await asked();
    await press('Not now');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Add \d/ })).toBeNull());
    cleanup();

    render(<Home />);
    const back = await screen.findByRole('button', link);
    await settled();
    expect(screen.queryByRole('button', { name: /^Add \d/ })).toBeNull();
    expect(api.requests).toEqual([]);
    expect(await v1.titles()).toEqual(everything);

    fireEvent.click(back);

    expect(await offer()).toHaveFocus();
    expect(screen.queryByRole('button', link)).toBeNull();
    await add();
    await heading('Your 2 notes and 1 page are saved');
    expect(saved()).toEqual(everything);
    await waitFor(async () => expect(await indexedDB.databases()).toEqual([]));
    expect(screen.queryByRole('button', link)).toBeNull();
  });

  it('are offered to the next person who signs in after Not now', async () => {
    await asked();
    await press('Not now');
    await screen.findByRole('button', link);
    await signOut();
    await heading('Sign in to keep your 2 notes and 1 page');

    await signIn('bob@example.com');

    expect(await offer()).toHaveTextContent('bob@example.com');
    expect(api.notes()).toEqual([]);
  });

  it('can be taken to another account, which is signed in to in their place and agrees for itself', async () => {
    const { v1 } = await asked();

    await press('Sign in with another account');

    await heading('Sign in to keep your 2 notes and 1 page');
    await waitFor(() => expect(browser.openedTabs).toHaveLength(1));
    const page = new URL(browser.openedTabs[0]!);
    expect(page.origin + page.pathname).toBe('https://app.example/auth');
    expect(page.searchParams.get('account')).toBe('another');
    expect(browser.stored.has('agreed')).toBe(false);
    expect(api.requests).toEqual([]);
    expect(await v1.titles()).toEqual(everything);
  });

  it('wait beside the account’s own, which are saved without asking', async () => {
    const v1 = await leftBy1213(browser);
    await v1.write({ id: 'adas', userId: ada, contentType: 'note', title: 'Ada’s, never synced' });
    render(<Home />);

    await signIn();

    await heading('Your note is saved');
    await offer();
    expect(saved()).toEqual(['Ada’s, never synced']);
    expect(await v1.titles()).toEqual(everything);
    await add();
    await heading('Your 2 notes and 1 page are saved');
    expect(saved()).toEqual(['Ada’s, never synced', ...everything]);
  });
});

describe('a guest who signs up or in, and adds their notes', () => {
  const moved = 'Your 2 notes and 1 page are saved';

  it('has their notes, pages and decks saved as they were, and then the old copy and session deleted', async () => {
    const v1 = await leftBy1213(browser);
    const before = await v1.rows();
    render(<Home />);
    await heading(/^Sign in to keep/);

    await signIn();
    await add();

    await heading(moved);
    expect(saved()).toEqual(everything);
    for (const title of everything) {
      const { _meta, _rev, _attachments, ...written } = before.find((row) => row.title === title)!;
      expect(savedNote(title)).toMatchObject({ ...written, _deleted: false, userId: 'ada@example.com' });
    }
    expect(savedNote('Opportunity cost')).toMatchObject({
      topicId: savedNote('Economics').id,
      tags: ['costs', 'choices'],
      flashcard: { front: 'What is opportunity cost?' },
      cloze: { answers: ['next best'] },
      reviewData: { interval: 3, nextReviewDate: '2026-12-25T09:00:06.598Z' },
    });
    await waitFor(async () => expect(await indexedDB.databases()).toEqual([]));
    await waitFor(() => expect(oldSessionLeft()).toEqual([]));
    await signOut();
    await heading('Sign up to remember what you save');
  });

  it('has nothing sent before agreeing', async () => {
    const v1 = await leftBy1213(browser);
    browser.stored.set('session', api.signIn('ada@example.com'));
    render(<Home />);
    await heading('Before you save');
    await settled();
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    expect(api.requests).toEqual([]);

    await press('Agree');
    await add();

    await heading(moved);
    expect(await v1.titles()).toEqual([]);
  });

  it('keeps everything here when they can’t be saved, says so, and saves them on Retry', async () => {
    const v1 = await leftBy1213(browser);
    render(<Home />);
    api.offline = true;

    await signIn();
    await add();

    await heading('Your 2 notes and 1 page aren’t all in your account yet');
    expect(screen.getByRole('alert')).toHaveTextContent('still on this computer');
    expect(await v1.titles()).toEqual(everything);
    expect(oldSessionLeft()).toEqual(['token', 'refreshToken', 'user', 'isAnonymous']);

    await signOut();
    await heading('Sign in to keep your 2 notes and 1 page');
    await signIn();
    await add();
    await heading(/yet$/);
    api.offline = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await heading(moved);
    expect(saved()).toEqual(everything);
  });

  it('is told of the move again after Chrome closed half-way through it, and it finishes with no second copy', async () => {
    const v1 = await leftBy1213(browser);
    for (let n = 0; n < 60; n++) await v1.write({ id: `more-${n}`, userId: guest, contentType: 'note', title: `More ${n}` });
    api.pushesLeft = 1;
    render(<Home />);
    await signIn();
    await add();
    await heading('Your 62 notes and 1 page aren’t all in your account yet');
    const half = api.notes().length;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(64);
    expect(await v1.titles()).toHaveLength(64);
    cleanup();

    api.pushesLeft = Infinity;
    const release = api.hold();
    render(<Home />);
    expect(await screen.findByText('Saving your 62 notes and 1 page to your account…')).toBeVisible();
    release();

    await heading('Your 62 notes and 1 page are saved');
    expect(saved()).toHaveLength(64);
    expect(await v1.titles()).toEqual([]);
  });

  it('gets no second copy when the answer to a save was lost, nor an older one of a note changed since', async () => {
    await leftBy1213(browser);
    api.lostReplies = 1;
    render(<Home />);
    await signIn();
    await add();
    await heading(/yet$/);
    api.editElsewhere(savedNote('Sunk cost').id, { title: 'Sunk cost, changed on the phone' });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await heading(moved);
    expect(saved()).toEqual(['Economics', 'Opportunity cost', 'Sunk cost, changed on the phone', 'Week 1 reading']);
  });

  it('has them saved once where two windows ask, and the other stops asking', async () => {
    await leftBy1213(browser);
    const [one, two] = [render(<Home />), render(<Home />)];
    await signIn();
    const addIn = ({ container }: typeof one) => within(container).findByRole('button', { name: /^Add \d/ });
    await addIn(two);

    fireEvent.click(await addIn(one));

    await within(one.container).findByRole('heading', { name: moved });
    await waitFor(() => expect(within(two.container).queryByRole('button', { name: /^Add \d/ })).toBeNull());
    expect(api.requests.filter((url) => url.endsWith('/sync/push'))).toHaveLength(1);
  });

  it.each<[string, number, number, string]>([
    ['and isn’t asked about them in a window opened as they are saved', 0, Infinity, moved],
    ['and has a window opened meanwhile go on with a save that stopped', 60, 1, 'Your 62 notes and 1 page aren’t all in your account yet'],
  ])('%s', async (_, more, pushesLeft, ends) => {
    const v1 = await leftBy1213(browser);
    for (let n = 0; n < more; n++) await v1.write({ id: `more-${n}`, userId: guest, contentType: 'note', title: `More ${n}` });
    api.pushesLeft = pushesLeft;
    const one = render(<Home />);
    await signIn();
    const release = api.hold();
    await add();
    await screen.findByText(/^Saving/);
    const two = render(<Home />);
    await settled();

    release();

    await within(one.container).findByRole('heading', { name: ends });
    if (more > 0) await within(two.container).findByRole('heading', { name: ends });
    await settled();
    expect(within(two.container).queryByRole('button', { name: /^Add \d/ })).toBeNull();
    expect(within(two.container).queryByText(/only on this computer/)).toBeNull();
  });

  it('has the rest saved only to the account a stopped save had begun with, which the panel names', async () => {
    const v1 = await leftBy1213(browser);
    const bob = 'user-bob@example.com';
    await v1.write({ id: 'bobs', userId: bob, contentType: 'note', title: 'Bob’s, never synced' });
    api.lostReplies = 1;
    render(<Home />);
    await signIn();
    await add();
    await heading(/yet$/);
    await signOut();
    cleanup();

    render(<Home />);
    await heading('Sign in to keep your 2 notes and 1 page');
    expect(screen.getByText(/started saving them to ada@example\.com/)).toBeVisible();
    await signIn('bob@example.com');
    await heading('Your note is saved');
    const of = (email: string) => saved(api.notes().filter(({ userId }) => userId === email));
    expect(of('bob@example.com')).toEqual(['Bob’s, never synced']);
    expect(await v1.titles()).toEqual(everything);
    await signOut();
    await heading('Sign in to keep your 2 notes and 1 page');
    await signIn();

    await heading(moved);
    expect(of('ada@example.com')).toEqual(everything);
    expect(of('bob@example.com')).toEqual(['Bob’s, never synced']);
    await waitFor(async () => expect(await indexedDB.databases()).toEqual([]));
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      'it couldn’t be reached',
      async () => {
        api.offline = true;
        await signIn();
        await add();
        await heading(/yet$/);
        await signOut();
        api.offline = false;
      },
    ],
    [
      'they signed out as the move began',
      async () => {
        const release = api.hold();
        await signIn();
        await add();
        await screen.findByText(/^Saving/);
        await signOut();
        release();
        await settled();
      },
    ],
  ])('can have them saved to another account where none were sent to the first, as %s', async (_, stop) => {
    await leftBy1213(browser);
    render(<Home />);
    await stop();

    await signIn('bob@example.com');
    await add();

    await heading(moved);
    expect(api.notes().map(({ userId }) => userId)).toEqual(Array(4).fill('bob@example.com'));
  });

  const inAccount = async (v1: Awaited<ReturnType<typeof leftBy1213>>, title: string, fields: Record<string, unknown> = {}) => {
    const { _meta, _rev, _attachments, ...doc } = (await v1.rows()).find((row) => row.title === title)!;
    api.savedElsewhere({ ...doc, _deleted: false, userId: 'ada@example.com', ...fields });
  };

  it.each<[string, Record<string, unknown> | undefined]>([
    ['lacks', undefined],
    ['has an earlier copy of', { title: 'Econ', updatedAt: 1 }],
  ])('has the deck saved that their note is in, where the account has the note but %s the deck', async (_, deck) => {
    const v1 = await leftBy1213(browser);
    await v1.write({ id: 'studies', userId: guest, contentType: 'topic', title: 'Studies' });
    await v1.change('Economics', { topicId: 'studies' });
    await inAccount(v1, 'Opportunity cost', { content: 'Changed on the phone', updatedAt: Date.now() });
    if (deck) await inAccount(v1, 'Economics', deck);
    const note = savedNote('Opportunity cost');
    render(<Home />);

    await signIn();
    await add();

    await heading(moved);
    expect(savedNote('Economics')).toMatchObject({ id: note.topicId, topicId: 'studies' });
    expect(saved()).toEqual([...everything, 'Studies'].sort());
    expect(savedNote('Opportunity cost')).toEqual(note);
  });

  it('has the topic saved that their deck is in, where the account has the deck but not the topic', async () => {
    const v1 = await leftBy1213(browser);
    await v1.write({ id: 'studies', userId: guest, contentType: 'topic', title: 'Studies' });
    await v1.change('Economics', { topicId: 'studies' });
    await inAccount(v1, 'Economics');
    await inAccount(v1, 'Opportunity cost');
    render(<Home />);

    await signIn();
    await add();

    await heading(moved);
    expect(saved()).toContain('Studies');
  });

  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ['the account', { topicId: null, updatedAt: Date.now() }, {}],
    ['1.2.13', { updatedAt: 1 }, { topicId: null }],
  ])('has no deck saved that %s last took its note out of', async (_, account, left) => {
    const v1 = await leftBy1213(browser);
    await inAccount(v1, 'Opportunity cost', account);
    await v1.change('Opportunity cost', left);
    render(<Home />);

    await signIn();
    await add();

    await heading(moved);
    expect(saved()).toEqual(['Opportunity cost', 'Sunk cost', 'Week 1 reading']);
    expect(savedNote('Opportunity cost').topicId).toBeNull();
  });

  it('has a note in a deck that is gone saved in none', async () => {
    const v1 = await leftBy1213(browser);
    await v1.change('Economics', { _deleted: '1' });
    render(<Home />);

    await signIn();
    await add();

    await heading(moved);
    expect(savedNote('Opportunity cost').topicId).toBeNull();
    expect(savedNote('Economics')).toBeUndefined();
  });

  it('can put the message away', async () => {
    await leftBy1213(browser);
    render(<Home />);
    await signIn();
    await add();
    await heading(moved);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: moved })).toBeNull());
  });
});

describe('someone signed in to 1.2.13 with an account', () => {
  /** Everything in the fixture is ada's, and the server holds it all as 1.2.13 synced it. */
  async function synced() {
    const v1 = await leftBy1213(browser);
    await v1.belongsTo(ada);
    for (const { _meta, _rev, _attachments, _deleted, ...doc } of await v1.rows()) api.savedElsewhere({ ...doc, userId: 'ada@example.com', _deleted: _deleted === '1' });
    return v1;
  }

  it('has the edits, deletions and reviews that hadn’t synced saved, and nothing else written', async () => {
    const v1 = await synced();
    const page = savedNote('Week 1 reading');
    const later = Date.now();
    await v1.change('Opportunity cost', { content: 'Edited on a train', updatedAt: later });
    await v1.change('Sunk cost', { _deleted: '1', updatedAt: later });
    await v1.write({ id: `reviewDay-${ada}-2026-12-30`, userId: ada, contentType: 'reviewDay', date: '2026-12-30', updatedAt: later });
    await v1.write({ id: 'new', userId: ada, contentType: 'note', title: 'Written on a train', topicId: v1.ids.Economics, updatedAt: later });
    render(<Home />);

    await signIn();

    await heading('Your 2 notes are saved');
    expect(savedNote('Opportunity cost').content).toBe('Edited on a train');
    expect(savedNote('Sunk cost')._deleted).toBe(true);
    expect(savedNote('Written on a train').topicId).toBe(v1.ids.Economics);
    expect(api.notes()).toContainEqual(expect.objectContaining({ date: '2026-12-30' }));
    expect(savedNote('Week 1 reading')).toEqual(page);
    await waitFor(async () => expect(await indexedDB.databases()).toEqual([]));
  });

  it('has a later deletion saved over an earlier one, so an edit made between them can’t bring the note back', async () => {
    const v1 = await synced();
    const deletedAt = Date.now();
    await v1.change('Sunk cost', { _deleted: '1', updatedAt: deletedAt });
    api.savedElsewhere({ ...savedNote('Sunk cost'), _deleted: true, updatedAt: deletedAt - 20_000 });
    render(<Home />);

    await signIn();

    await waitFor(async () => expect(await indexedDB.databases()).toEqual([]));
    expect(savedNote('Sunk cost')).toMatchObject({ _deleted: true, updatedAt: deletedAt });
  });

  it('keeps the account’s later version of a note', async () => {
    const v1 = await synced();
    await v1.change('Sunk cost', { title: 'Sunk cost, edited on a train', updatedAt: Date.now() - 1000 });
    api.editElsewhere(v1.ids['Sunk cost']!, { title: 'Sunk cost, from the phone' });
    render(<Home />);

    await signIn();

    await waitFor(async () => expect(await indexedDB.databases()).toEqual([]));
    expect(saved()).toContain('Sunk cost, from the phone');
    expect(saved()).not.toContain('Sunk cost, edited on a train');
  });

  it('is told nothing where everything had synced, and the old copy goes', async () => {
    await synced();
    const release = api.hold();
    render(<Home />);
    await signIn();
    await settled();
    expect(screen.queryByText(/^Saving/)).toBeNull();
    release();

    await waitFor(async () => expect(await indexedDB.databases()).toEqual([]));
    expect(screen.queryByRole('heading', { name: /saved$/ })).toBeNull();
  });

  it('never has them offered or sent to another account, and has them saved on signing in themselves', async () => {
    const v1 = await leftBy1213(browser);
    await v1.belongsTo(ada);
    render(<Home />);

    await signIn('bob@example.com');
    await waitFor(() => expect(oldSessionLeft()).toEqual([]));
    expect(api.notes()).toEqual([]);
    expect(await v1.titles()).toEqual(everything);
    await signOut();
    await signIn();

    await heading('Your 2 notes and 1 page are saved');
    expect(saved()).toEqual(everything);
  });

  it('hears that edits may be missing when they can’t be saved, and has them saved on Retry', async () => {
    const v1 = await synced();
    await v1.change('Sunk cost', { title: 'Sunk cost, edited on a train', updatedAt: Date.now() });
    api.offline = true;
    render(<Home />);
    await signIn();
    await heading('Some of your edits may not be in your account yet');

    api.offline = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await heading('Your note is saved');
    expect(saved()).toContain('Sunk cost, edited on a train');
  });
});
