import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { installChrome } from '../test/fakeChrome';
import { fakeContentApi } from '../test/fakeContentApi';
import '../test/page';

let browser: ReturnType<typeof installChrome>;
let api: ReturnType<typeof fakeContentApi>;

const flashcard = { front: 'What does slow-wave sleep do?', back: 'It replays the day', hint: '' };
const cloze = { title: '', text: 'Missing a night cuts learning by {{40%}}', answers: ['40%'] };
const replays = { title: 'Sleep replays the day', line: 'Slow-wave sleep replays the day’s memories.', flashcard };
const allNighters = { title: 'All-nighters cost learning', line: 'Skipping a night cuts learning by 40%.', cloze };
const naps = { title: 'Short naps help', line: 'Twenty minutes is enough.', flashcard: { ...flashcard, front: 'How long is a good nap?' } };

beforeEach(async () => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  vi.stubEnv('VITE_CONTENT_API_URL', 'https://api.example/api');
  document.body.innerHTML = '';
  getSelection()!.removeAllRanges();
  browser = installChrome();
  Object.assign(browser.tab, { title: 'How sleep helps you remember', url: 'https://sleep.example/memory' });
  api = fakeContentApi('https://api.example/api');
  api.decks = [{ id: 'mem', title: 'Memory and learning' }];
  api.ideas = () => ({ ideas: [replays, allNighters, naps], deckId: 'mem' });
  browser.stored.set('session', api.signIn('ada@example.com'));
  browser.stored.set('agreed', true);
  vi.resetModules();
  await import('../background');
  browser.install();
});

function show(html: string) {
  const page = document.createElement('div');
  page.innerHTML = html;
  document.body.prepend(page);
}

const sleepPage = `<nav>Menu</nav><main>${'Sleep helps memory. '.repeat(20)}</main><footer>Cookies</footer>`;

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const idea = (title: string) => screen.getByRole('checkbox', { name: new RegExp(`^${title}`) });

async function openPanel(html = sleepPage) {
  show(html);
  browser.pressIcon();
  browser.panel = render(<Home />).container;
  await screen.findByRole('button', { name: /^Key ideas from this page/ });
}

async function askForIdeas(html?: string) {
  await openPanel(html);
  press(/^Key ideas from this page/);
}

describe('proposing ideas', () => {
  it('reads the page’s main text only once the button is pressed', async () => {
    await openPanel();
    expect(api.requests).toEqual([]);

    press(/^Key ideas from this page/);
    await screen.findByRole('group', { name: 'Ideas to save' });

    expect(api.pages).toEqual([
      { text: 'Sleep helps memory. '.repeat(20).trim(), pageTitle: 'How sleep helps you remember', url: 'https://sleep.example/memory' },
    ]);
  });

  it('lists each idea to tick, with its line and the exercise it gets', async () => {
    await askForIdeas();
    await screen.findByText('How sleep helps you remember · sleep.example');

    expect(screen.getAllByRole('checkbox').map((box) => box.closest('label')!.textContent)).toEqual([
      'Sleep replays the daySlow-wave sleep replays the day’s memories.with a flashcard',
      'All-nighters cost learningSkipping a night cuts learning by 40%.with a cloze',
      'Short naps helpTwenty minutes is enough.with a flashcard',
    ]);
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
  });

  it('cuts a very long page to its first 30,000 characters', async () => {
    await askForIdeas(`<main>A${'b'.repeat(40_000)}</main>`);
    await screen.findByRole('group', { name: 'Ideas to save' });

    expect(api.pages[0]!.text).toBe(`A${'b'.repeat(29_999)}`);
  });

  it.each([
    ['has too little text', () => (api.ideas = () => ({ ideas: [], tooLittleText: true })), /too little text/],
    ['has nothing to learn', () => (api.ideas = () => ({ ideas: [] })), /found no key ideas/],
    ['is refused', () => (api.refusal = { status: 400, code: 'page_refused' }), /can’t suggest ideas from this page/],
    ['belongs to someone who said no to AI', () => (api.refusal = { status: 403, code: 'ai_off' }), /AI is off in your settings/],
  ])('says so, without ideas, when the page %s', async (_, set, message) => {
    set();
    await askForIdeas();

    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    press('Back');
    expect(screen.getByRole('region', { name: 'Write a note' })).toBeVisible();
  });

  it('says a blank page has too little text without sending it', async () => {
    await askForIdeas('<main> </main>');

    expect(await screen.findByText(/too little text/)).toBeVisible();
    expect(api.pages).toEqual([]);
  });

  it('asks for the icon to be pressed on a tab it can’t read, rather than reading another', async () => {
    browser.openTab({ id: 8, windowId: 1, title: 'Other', url: 'https://other.example/' });
    await openPanel();
    act(() => browser.activate(8));

    press(/^Key ideas from this page/);

    expect(await screen.findByText(/Press the Memory Lab icon on this page/)).toBeVisible();
    expect(api.pages).toEqual([]);
  });

  it('keeps the title and link of the page it read when the tab has gone to another since', async () => {
    await openPanel();
    await screen.findByText(/^Select text on sleep\.example/);
    browser.afterRead = () => Object.assign(browser.tab, { title: 'Another page', url: 'https://sleep.example/another' });
    press(/^Key ideas from this page/);
    await screen.findByRole('group', { name: 'Ideas to save' });

    expect(api.pages[0]).toMatchObject({ pageTitle: 'How sleep helps you remember', url: 'https://sleep.example/memory' });
  });

  it('can be tried again when it fails', async () => {
    api.failing = true;
    await askForIdeas();
    const again = await screen.findByRole('button', { name: 'Try again' });
    api.failing = false;

    fireEvent.click(again);

    await screen.findByRole('group', { name: 'Ideas to save' });
  });
});

it('reads no page when the same person signs in again, until they ask', async () => {
  await askForIdeas();
  await screen.findByRole('group', { name: 'Ideas to save' });
  await act(() => chrome.storage.local.remove(['session']));
  await screen.findByRole('button', { name: 'Agree and sign up to start saving' });

  await act(() => chrome.storage.local.set({ agreed: true, session: api.signIn('ada@example.com') }));

  await screen.findByRole('region', { name: 'Write a note' });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(api.pages).toHaveLength(1);
});

describe('saving ideas', () => {
  it('makes one note of each ticked idea, with the page’s link, its exercise and the deck', async () => {
    await askForIdeas();
    await screen.findByRole('group', { name: 'Ideas to save' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(idea('Sleep replays the day'));
    expect(screen.getByRole('button', { name: 'Save 1 note' })).toBeEnabled();
    fireEvent.click(idea('All-nighters cost learning'));

    press('Save 2 notes');

    expect(await screen.findByText('Saved 2 notes to Memory and learning')).toBeVisible();
    expect(api.notes()).toEqual([
      expect.objectContaining({
        title: 'Sleep replays the day',
        content: 'Slow-wave sleep replays the day’s memories.\n\nSource: [sleep.example](https://sleep.example/memory)',
        topicId: 'mem',
        flashcard,
        draftedCard: { flashcard },
        captureMethod: 'keyIdeas',
      }),
      expect.objectContaining({ title: 'All-nighters cost learning', topicId: 'mem', cloze: expect.objectContaining({ text: cloze.text }) }),
    ]);
    expect(screen.getByRole('link', { name: /^Sleep replays the day/ })).toHaveAttribute('href', `https://app.example/notes/${api.notes()[0]!.id}`);

    press('Write a note');
    const recent = within(screen.getByRole('region', { name: 'Recently saved' }));
    expect(recent.getAllByRole('link').map((link) => link.textContent)).toEqual(['Sleep replays the dayFlashcard', 'All-nighters cost learningCloze']);
  });

  it('saves nothing on Not now', async () => {
    await askForIdeas();
    await screen.findByRole('group', { name: 'Ideas to save' });
    fireEvent.click(idea('Short naps help'));

    press('Not now');

    expect(screen.getByRole('region', { name: 'Write a note' })).toBeVisible();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(api.notes()).toEqual([]);
  });

  it('keeps the ticks when the save fails, and makes each note once', async () => {
    api.lostReplies = 1;
    await askForIdeas();
    await screen.findByRole('group', { name: 'Ideas to save' });
    fireEvent.click(idea('Short naps help'));

    press('Save 1 note');
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t save');
    expect(idea('Short naps help')).toBeChecked();
    press('Save 1 note');

    await screen.findByText('Saved 1 note to Memory and learning');
    expect(api.notes()).toHaveLength(1);
  });

  it('lists nothing as recently saved for someone who signed out before the save finished', async () => {
    await askForIdeas();
    await screen.findByRole('group', { name: 'Ideas to save' });
    fireEvent.click(idea('Short naps help'));
    const answer = api.hold();
    press('Save 1 note');
    press('Sign out');
    await screen.findByRole('button', { name: 'Agree and sign up to start saving' });

    await act(async () => (answer(), void (await new Promise((resolve) => setTimeout(resolve, 50)))));

    expect(browser.stored.has('recent')).toBe(false);
  });

  it('keeps what was being written', async () => {
    await openPanel();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Half a thought' } });
    press(/^Key ideas from this page/);
    await screen.findByRole('group', { name: 'Ideas to save' });

    press('Not now');

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Note' })).toHaveValue('Half a thought'));
  });
});
