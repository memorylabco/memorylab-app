import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { installChrome } from '../test/fakeChrome';
import { fakeContentApi } from '../test/fakeContentApi';
import { Welcome } from './Welcome';

const welcomePage = 'chrome-extension://memorylab/welcome.html';
const sentence = 'Octopuses have three hearts: two pump blood through the gills and one through the rest of the body.';

let browser: ReturnType<typeof installChrome>;
let api: ReturnType<typeof fakeContentApi>;

beforeEach(async () => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  vi.stubEnv('VITE_CONTENT_API_URL', 'https://api.example/api');
  document.body.innerHTML = '';
  Element.prototype.checkVisibility = () => true;
  browser = installChrome();
  api = fakeContentApi('https://api.example/api');
  vi.resetModules();
  await import('../background');
});

it('opens in a tab when the extension is installed, and not when it is updated', async () => {
  await act(async () => browser.install('update'));
  expect(browser.openedTabs).toEqual([]);

  await act(async () => browser.install('install'));
  expect(browser.openedTabs).toEqual([welcomePage]);
});

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const step = (name: string) => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(name);

it('goes through the four steps and back, and ends with signing up', () => {
  render(<Welcome />);

  step('Pin Memory Lab');
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  for (const name of ['Save what you select', 'Key ideas from a page', 'Write your own note', 'You’re ready']) {
    press('Next');
    step(name);
  }
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Skip the tour' })).toBeNull();

  press('Back');
  step('Write your own note');
});

it('can be skipped to its end', async () => {
  render(<Welcome />);

  press('Skip the tour');

  step('You’re ready');
  expect(await screen.findByRole('button', { name: 'Agree and sign up to start saving' })).toBeVisible();
});

it('moves the focus to each step, for a screen reader to read', async () => {
  render(<Welcome />);

  press('Next');

  await waitFor(() => expect(screen.getByRole('heading', { name: 'Save what you select' })).toHaveFocus());
});

it.each([
  ['Ctrl+Shift+Y', 'Or press Ctrl Shift Y'],
  ['⌥⇧S', 'Or press ⌥⇧S'],
])('shows the shortcut as Chrome has it: %s', async (shortcut, shown) => {
  browser.shortcut = shortcut;
  render(<Welcome />);
  press('Next');

  await waitFor(() => expect(screen.getByText(/^Or press/)).toHaveTextContent(shown));
});

it('names no shortcut when there is none', async () => {
  browser.shortcut = '';
  render(<Welcome />);
  press('Next');

  await act(async () => {});

  expect(screen.queryByText(/^Or press/)).toBeNull();
});

it('leads to signing up or in through the web app, until someone is signed in', async () => {
  render(<Welcome />);
  press('Skip the tour');

  fireEvent.click(await screen.findByRole('button', { name: 'Agree and sign up to start saving' }));
  await waitFor(() => expect(browser.openedTabs).toEqual([expect.stringMatching(/^https:\/\/app\.example\/auth\?extensionAuth=true/)]));

  await act(() => chrome.storage.local.set({ session: api.signIn('ada@example.com') }));
  expect(screen.queryByRole('button', { name: 'Agree and sign up to start saving' })).toBeNull();
  expect(screen.getByText(/You’re signed in/)).toBeVisible();
});

it.each([
  ['the menu', () => browser.rightClick('Save to Memory Lab', sentence)],
  ['the keyboard shortcut', () => browser.press('save-selection')],
])('shows a note written in advance for the practice save, with no request, from %s', async (_, start) => {
  await act(async () => browser.install('install'));
  browser.tab.url = welcomePage;
  render(<Welcome />);
  press('Next');
  render(<Home />);

  await act(async () => start());

  const note = await screen.findByRole('article', { name: 'Practice note' });
  expect(within(note).getByText('Octopuses have three hearts')).toBeVisible();
  fireEvent.click(within(note).getByRole('button', { name: /^Flashcard drafted for revision/ }));
  expect(within(note).getByText('How many hearts does an octopus have?')).toBeVisible();
  expect(await screen.findByText(/That’s it/)).toBeVisible();
  expect(browser.openedPanels).toEqual([1]);
  expect(api.requests).toEqual([]);
});

it('gives way to the first real save, and to Done', async () => {
  await act(async () => browser.install('install'));
  const page = browser.tab.url;
  const practise = async () => {
    browser.tab.url = welcomePage;
    await act(async () => browser.rightClick('Save to Memory Lab', sentence));
    await screen.findByRole('article', { name: 'Practice note' });
  };
  render(<Home />);

  await practise();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('article', { name: 'Practice note' })).toBeNull());

  await practise();
  browser.tab.url = page;
  await act(async () => browser.rightClick('Save to Memory Lab', 'osmosis'));
  expect(await screen.findByText('osmosis')).toBeVisible();
  expect(screen.queryByRole('article', { name: 'Practice note' })).toBeNull();
});
