import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { installChrome } from '../test/fakeChrome';
import { fakeContentApi } from '../test/fakeContentApi';
import { Welcome } from '../welcome/Welcome';

let browser: ReturnType<typeof installChrome>;
let api: ReturnType<typeof fakeContentApi>;

beforeEach(async () => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  vi.stubEnv('VITE_CONTENT_API_URL', 'https://api.example/api');
  Element.prototype.checkVisibility = () => true;
  browser = installChrome();
  // The selection is the one Chrome's menu gives.
  browser.unreadable = true;
  api = fakeContentApi('https://api.example/api');
  vi.resetModules();
  await import('../background');
  await act(async () => browser.install());
  browser.openedTabs.length = 0;
});

const save = () => act(async () => browser.rightClick('Save to Memory Lab', 'osmosis'));
const skipTour = () => screen.queryAllByRole('button', { name: 'Skip the tour' }).forEach((skip) => fireEvent.click(skip));
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
const signIn = () => act(() => chrome.storage.local.set({ session: api.signIn('ada@example.com') }));

it.each([
  ['the end of the tour', Welcome],
  ['the panel', Home],
])('says what saving sends, above the button that agrees to it, on %s', async (_, Screen) => {
  render(<Screen />);
  skipTour();

  const button = await screen.findByRole('button', { name: 'Agree and sign up to start saving' });
  const disclosure = screen.getByText(/the text you select, about a paragraph on either side.* go to Memory Lab/);
  expect(disclosure.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(screen.getByRole('button', { name: 'I have an account: agree and sign in' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', 'https://www.memorylab.co/privacy-policy');
});

it('saves what waited once someone has agreed at the end of the tour and signed in', async () => {
  render(<Welcome />);
  skipTour();
  fireEvent.click(await screen.findByRole('button', { name: 'Agree and sign up to start saving' }));
  await waitFor(() => expect(browser.openedTabs).toHaveLength(1));
  render(<Home />);
  await save();
  await settle();
  expect(api.requests).toEqual([]);

  await signIn();

  await screen.findByRole('article', { name: 'Saved note' });
});

it('sends nothing for someone signed in who hasn’t agreed, until they do', async () => {
  browser.stored.set('session', api.signIn('ada@example.com'));
  render(<Home />);
  await save();
  const agree = await screen.findByRole('button', { name: 'Agree' });
  await settle();
  expect(api.requests).toEqual([]);

  fireEvent.click(agree);

  await screen.findByRole('article', { name: 'Saved note' });
  expect(screen.queryByRole('button', { name: 'Agree' })).toBeNull();
});

it('asks the next person again after signing out', async () => {
  browser.stored.set('session', api.signIn('ada@example.com'));
  browser.stored.set('agreed', true);
  render(<Home />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
  await screen.findByRole('button', { name: 'Agree and sign up to start saving' });

  await signIn();

  expect(await screen.findByRole('button', { name: 'Agree' })).toBeVisible();
});
