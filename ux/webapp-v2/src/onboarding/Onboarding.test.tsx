import type { ContentDocument } from '@memorylab/core';
import { documentsToPush, onboardingCompleted, settings, storePull } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';

import { finishFirstSync } from '../sync/syncStatus';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, findApp, openApp, queryApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';
import { typedText } from '../update/typedText';
import { v1Browser, v1GuestSession } from '../test/v1Browser';

const welcome = 'Welcome to Memory Lab';
const whatsNew = 'Welcome to the new Memory Lab';
const mode = 'How should AI file your new notes?';
const decks = 'What are you learning?';

/** A browser where ada is signed in, her first sync has finished, and her account hasn't completed onboarding. */
function newBrowser(options: { firstSyncFinished?: boolean; lasting?: boolean } = {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let ada = '';
  firebase.onUserChanged((user) => (ada = user!.id))();
  const browser = testStorage({ onboardingCompleted: false, ...options });
  let pulls = 0;
  /** Stores the server's copies, as a pull does. */
  const pull = (docs: ContentDocument[]) => storePull(browser.db, ada, docs, { token: `pull-${++pulls}` });
  const open = (path = '/') => openApp(path, firebase, browser.storage);
  return { firebase, ada, ...browser, pull, open };
}

const serverCopy = (userId: string, id: string, fields: Record<string, unknown>): ContentDocument => ({
  id,
  userId,
  contentType: 'note',
  createdAt: 100,
  updatedAt: 100,
  _deleted: false,
  serverEtag: `"${id}-etag"`,
  ...fields,
});

const notes = (userId: string, count: number, fields: Record<string, unknown> = {}) =>
  Array.from({ length: count }, (_, index) => serverCopy(userId, `note-${index}`, { title: `Note ${index}`, ...fields }));

const deckCopies = (userId: string, count: number) =>
  Array.from({ length: count }, (_, index) => serverCopy(userId, `deck-${index}`, { contentType: 'deck', title: `Deck ${index}` }));

const heading = (name: string) => screen.findByRole('heading', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const dots = () => screen.getByRole('img', { name: /^Step \d+ of \d+$/ });
const sidebarDecks = () =>
  within(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('region', { name: 'Decks' }))
    .getAllByRole('link')
    .map((link) => link.textContent);

afterEach(() => {
  closeApps();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test('an empty account sees Welcome, at whatever address v2 opened, with three steps and a way to skip', async () => {
  const browser = newBrowser();

  browser.open('/notes');

  expect(await heading(welcome)).toBeInTheDocument();
  expect(
    screen.getByText('Write down what you learn. Memory Lab connects it to what you know, and brings it back before you forget it.'),
  ).toBeInTheDocument();
  expect(dots()).toHaveAccessibleName('Step 1 of 3');
  expect(button('Skip setup')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem').map((item) => item.querySelector('strong')?.textContent)).toEqual([
    'Capture in seconds',
    'Notes that connect themselves',
    'Revision that sticks',
  ]);
  expect(button('Get started')).toBeInTheDocument();
  expect(queryApp()).not.toBeInTheDocument();
});

test('each step moved to has the focus on its heading, with its first control next', async () => {
  const user = userEvent.setup();
  newBrowser().open();
  await heading(welcome);

  await user.click(button('Get started'));
  await waitFor(async () => expect(await heading(mode)).toHaveFocus());
  await user.tab();
  expect(screen.getByRole('radio', { name: 'Autopilot' })).toHaveFocus();

  await user.click(button('Continue'));
  await waitFor(async () => expect(await heading(decks)).toHaveFocus());
  await user.tab();
  expect(button('Languages')).toHaveFocus();

  await user.click(button('Back'));
  await waitFor(async () => expect(await heading(mode)).toHaveFocus());
  await user.click(button('Back'));
  await waitFor(async () => expect(await heading(welcome)).toHaveFocus());
  await user.tab();
  expect(button('Get started')).toHaveFocus();
});

test('an account that completed onboarding opens as before', async () => {
  const browser = newBrowser();
  browser.pull([serverCopy(browser.ada, `settings-${browser.ada}`, { contentType: 'settings', onboardingCompleted: true })]);

  browser.open('/notes');

  await findApp();
  expect(screen.queryByRole('heading', { name: welcome })).not.toBeInTheDocument();
  expect(currentPath()).toBe('/notes');
});

test('waits for the first sync in this browser, and counts what it brought', async () => {
  const browser = newBrowser({ firstSyncFinished: false });
  browser.open();
  await heading('Getting your notes');

  await act(async () => {
    await browser.storage.write('storePull', browser.ada, [...notes(browser.ada, 2), ...deckCopies(browser.ada, 1)], { token: 'all' });
    finishFirstSync(browser.db, browser.ada);
    await browser.storage.write('storePull', browser.ada, [], { token: 'all' });
  });

  expect(await heading(whatsNew)).toBeInTheDocument();
  expect(dots()).toHaveAccessibleName('Step 1 of 2');
});

test('comes after the notes from the old Memory Lab, once they are answered', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  const v1 = await v1Browser();
  v1GuestSession('guest-1');
  await v1.insert({ id: 'hola', userId: 'guest-1', contentType: 'note', title: 'Hola', content: 'Hello' });
  await v1.close();
  browser.open();
  await heading('Notes from the old Memory Lab');
  expect(screen.queryByRole('heading', { name: welcome })).not.toBeInTheDocument();

  await user.click(button('Add 1 note'));

  expect(await heading(whatsNew)).toBeInTheDocument();
  expect(screen.getByText('Everything you had is here: 1 note, with their tags and pages.')).toBeInTheDocument();
});

test('an account with notes sees what’s changed, with its counts, in two steps', async () => {
  const browser = newBrowser();
  browser.pull([...notes(browser.ada, 1284), ...deckCopies(browser.ada, 23)]);

  browser.open();

  expect(await heading(whatsNew)).toBeInTheDocument();
  expect(screen.getByText('Everything you had is here: 1,284 notes in 23 decks, with their tags and pages.')).toBeInTheDocument();
  expect(dots()).toHaveAccessibleName('Step 1 of 2');
  expect(screen.getAllByRole('listitem').map((item) => item.querySelector('strong')?.textContent)).toEqual([
    'Your notes connect themselves',
    'Revision asks more',
    'Study AI drafts notes for you',
  ]);
  expect(button('Skip setup')).toBeInTheDocument();
  expect(button('Continue')).toBeInTheDocument();
});

test('counts one note in one deck in the singular', async () => {
  const browser = newBrowser();
  browser.pull([...deckCopies(browser.ada, 1), ...notes(browser.ada, 1, { topicId: 'deck-0' })]);

  browser.open();

  await heading(whatsNew);
  expect(screen.getByText('Everything you had is here: 1 note in 1 deck, with their tags and pages.')).toBeInTheDocument();
});

test('keeps the steps it opened with while notes arrive', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.open();
  await heading(welcome);

  await act(() => browser.storage.write('storePull', browser.ada, notes(browser.ada, 3), { token: 'later' }));
  await user.click(button('Get started'));
  await heading(mode);
  expect(dots()).toHaveAccessibleName('Step 2 of 3');
  await user.click(button('Continue'));

  expect(await heading(decks)).toBeInTheDocument();
  expect(dots()).toHaveAccessibleName('Step 3 of 3');
});

test('opens the mode on Autopilot, and saves it on Continue', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.pull(notes(browser.ada, 1));
  browser.open();
  await heading(whatsNew);
  await user.click(button('Continue'));
  await heading(mode);

  expect(screen.getByRole('radio', { name: 'Autopilot' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Copilot' })).not.toBeChecked();
  expect(screen.getByText('AI files your new notes in a deck and tags them for you.')).toBeInTheDocument();
  expect(screen.getByText('AI suggests a deck and tags for your new notes, and asks before adding them.')).toBeInTheDocument();
  expect(
    screen.getByText(
      'Either way, AI connects each new note to related ones, which is how your graph grows, and asks before merging two notes.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText('Your choice applies to notes you add from now on. You can change it in Settings at any time.'),
  ).toBeInTheDocument();
  await user.click(button('Continue'));

  await findApp();
  expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'autopilot' });
});

test('on an account with notes, Continue on the mode saves the mode picked, completes onboarding and opens Home', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.pull(notes(browser.ada, 1));
  browser.open('/notes');
  await heading(whatsNew);
  await user.click(button('Continue'));
  await heading(mode);

  await user.click(screen.getByRole('radio', { name: 'Copilot' }));
  await user.click(button('Continue'));

  await findApp();
  expect(currentPath()).toBe('/');
  expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'copilot', onboardingCompleted: true });
  expect(documentsToPush(browser.db, browser.ada)).toContainEqual(expect.objectContaining({ onboardingCompleted: true }));
});

test('opens the mode on the one saved before', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  await browser.storage.write('changeAiMode', browser.ada, 'copilot');
  browser.open();
  await heading(welcome);

  await user.click(button('Get started'));

  await heading(mode);
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
});

test('someone who leaves before the end starts again from the first step, with the mode they saved', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  const first = browser.open();
  await heading(welcome);
  await user.click(button('Get started'));
  await heading(mode);
  await user.click(screen.getByRole('radio', { name: 'Copilot' }));
  await user.click(button('Continue'));
  await heading(decks);
  first.close();

  browser.open();

  expect(await heading(welcome)).toBeInTheDocument();
  await user.click(button('Get started'));
  await heading(mode);
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
});

test('Skip setup shows on every step but the last, and opens Home, completed for good', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.open('/notes');
  await heading(welcome);
  await user.click(button('Get started'));
  await heading(mode);
  expect(button('Skip setup')).toBeInTheDocument();
  await user.click(button('Continue'));
  await heading(decks);
  expect(screen.queryByRole('button', { name: 'Skip setup' })).not.toBeInTheDocument();
  closeApps();
  browser.open('/notes');
  await heading(welcome);

  await user.click(button('Skip setup'));

  await findApp();
  expect(currentPath()).toBe('/');
  expect(onboardingCompleted(browser.db, browser.ada)).toBe(true);
  closeApps();
  browser.open('/notes');
  await findApp();
  expect(screen.queryByRole('heading', { name: welcome })).not.toBeInTheDocument();
});

async function openDecks(browser: ReturnType<typeof newBrowser>, path?: string) {
  const user = userEvent.setup();
  browser.open(path);
  await heading(welcome);
  await user.click(button('Get started'));
  await heading(mode);
  await user.click(button('Continue'));
  await heading(decks);
  return user;
}

const chips = () =>
  within(screen.getByRole('group', { name: 'Subjects' }))
    .getAllByRole('button')
    .map((chip) => [chip.textContent, chip.getAttribute('aria-pressed') === 'true']);

test('offers subjects to pick, none picked, and counts the decks to create', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);

  expect(screen.getByText('Each one becomes a deck for its notes. Pick a few, or add your own.')).toBeInTheDocument();
  expect(chips()).toEqual(
    ['Languages', 'Biology', 'Medicine', 'History', 'Law', 'Programming', 'Maths', 'Psychology', 'Economics', 'Music'].map(
      (subject) => [subject, false],
    ),
  );
  expect(button('Create decks')).toBeDisabled();

  await user.click(button('Biology'));
  expect(button('Create 1 deck')).toBeEnabled();
  await user.click(button('Law'));
  expect(button('Create 2 decks')).toBeEnabled();
  await user.click(button('Biology'));
  expect(button('Create 1 deck')).toBeEnabled();
  expect(chips().filter(([, picked]) => picked)).toEqual([['Law', true]]);
});

test('puts a subject typed before the others, picked, and picks one already there instead of adding it again', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);
  const field = screen.getByRole('textbox', { name: 'Add a subject' });
  expect(field).toHaveAttribute('placeholder', 'Add your own, such as Organic chemistry');

  await user.type(field, 'Organic chemistry');
  await user.click(button('Add'));
  await user.type(field, '  biology ');
  await user.click(button('Add'));
  await user.type(field, 'ORGANIC CHEMISTRY{Enter}');

  expect(field).toHaveValue('');
  expect(chips().slice(0, 3)).toEqual([
    ['Organic chemistry', true],
    ['Languages', false],
    ['Biology', true],
  ]);
  expect(chips()).toHaveLength(11);
  expect(button('Create 2 decks')).toBeEnabled();
});

test('creates a deck for each subject picked, completes onboarding and opens Home, whose sidebar lists them', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);
  await user.type(screen.getByRole('textbox', { name: 'Add a subject' }), 'Organic chemistry');
  await user.click(button('Add'));
  await user.click(button('Maths'));

  await user.click(button('Create 2 decks'));

  await findApp();
  expect(currentPath()).toBe('/');
  await waitFor(() => expect(sidebarDecks().sort()).toEqual(['Maths', 'Organic chemistry']));
  expect(onboardingCompleted(browser.db, browser.ada)).toBe(true);
});

test('“I’ll add decks later” completes onboarding without making any', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);
  await user.click(button('Biology'));

  await user.click(button('I’ll add decks later'));

  await findApp();
  expect(currentPath()).toBe('/');
  expect(onboardingCompleted(browser.db, browser.ada)).toBe(true);
  expect(documentsToPush(browser.db, browser.ada).filter((doc) => doc.contentType === 'deck')).toEqual([]);
});

test('stays on the step, saying so, when its choice can’t be saved', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.pull(notes(browser.ada, 1));
  browser.open();
  await heading(whatsNew);
  await user.click(button('Continue'));
  await heading(mode);
  await user.click(screen.getByRole('radio', { name: 'Copilot' }));
  browser.refuseNext('changeAiMode');

  await user.click(button('Continue'));

  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save your choice. Try again.');
  expect(screen.getByRole('heading', { name: mode })).toBeInTheDocument();
  await user.click(button('Continue'));
  await findApp();
  expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'copilot', onboardingCompleted: true });
});

test('once its decks are made but setup can’t finish, keeps the subjects picked and only tries finishing again', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);
  await user.click(button('Biology'));
  browser.refuseNext('completeOnboarding');

  await user.click(button('Create 1 deck'));

  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t finish setup. Try again.');
  expect(queryApp()).not.toBeInTheDocument();
  expect(button('Law')).toBeDisabled();
  expect(button('Biology')).toBeDisabled();
  expect(screen.getByRole('textbox', { name: 'Add a subject' })).toBeDisabled();
  expect(button('I’ll add decks later')).toBeDisabled();
  await user.click(button('Create 1 deck'));
  await findApp();
  await waitFor(() => expect(sidebarDecks()).toEqual(['Biology']));
});

test('closes, keeping what was saved, once another tab completes it', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.pull(notes(browser.ada, 1));
  const first = browser.open('/notes');
  const second = browser.open('/notes');
  for (const tab of [first, second]) {
    await user.click(await within(tab.container).findByRole('button', { name: 'Continue' }));
    await within(tab.container).findByRole('heading', { name: mode });
  }

  await user.click(within(first.container).getByRole('radio', { name: 'Copilot' }));
  await user.click(within(first.container).getByRole('button', { name: 'Continue' }));

  await waitFor(() => expect(within(second.container).queryByRole('heading', { name: mode })).not.toBeInTheDocument());
  expect(within(second.container).getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'copilot', onboardingCompleted: true });
});

test('opens v2 without onboarding where the browser can’t read storage', async () => {
  const browser = newBrowser({ lasting: false });

  browser.open();

  await findApp();
  expect(screen.queryByRole('heading', { name: welcome })).not.toBeInTheDocument();
});

test('every step after the first has Back, which opens the step before with what was picked on it', async () => {
  const browser = newBrowser();
  const user = userEvent.setup();
  browser.open();
  await heading(welcome);
  expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
  await user.click(button('Get started'));
  await heading(mode);
  await user.click(screen.getByRole('radio', { name: 'Copilot' }));

  await user.click(button('Back'));
  expect(await heading(welcome)).toBeInTheDocument();
  expect(dots()).toHaveAccessibleName('Step 1 of 3');
  await user.click(button('Get started'));
  await heading(mode);
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
  await user.click(button('Continue'));
  await heading(decks);
  await user.click(button('Biology'));
  await user.type(screen.getByRole('textbox', { name: 'Add a subject' }), 'Organic chemistry{Enter}');
  await user.type(screen.getByRole('textbox', { name: 'Add a subject' }), 'Spanish');

  await user.click(button('Back'));
  await heading(mode);
  expect(screen.getByRole('radio', { name: 'Copilot' })).toBeChecked();
  await user.click(button('Continue'));

  await heading(decks);
  expect(chips().filter(([, picked]) => picked)).toEqual([
    ['Organic chemistry', true],
    ['Biology', true],
  ]);
  expect(screen.getByRole('textbox', { name: 'Add a subject' })).toHaveValue('Spanish');
});

test('the browser’s Back and Forward move between the steps already seen', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser, '/notes?deck=1');
  await user.click(button('Biology'));

  window.history.back();
  expect(await heading(mode)).toBeInTheDocument();
  window.history.back();
  expect(await heading(welcome)).toBeInTheDocument();
  window.history.forward();
  expect(await heading(mode)).toBeInTheDocument();
  window.history.forward();

  expect(await heading(decks)).toBeInTheDocument();
  expect(button('Biology')).toHaveAttribute('aria-pressed', 'true');
  expect(currentPath()).toBe('/notes?deck=1');
});

/** Opens v2 with a page visited before it in this tab. */
function openAfter(page: string, browser: ReturnType<typeof newBrowser>, path: string) {
  window.history.replaceState(null, '', page);
  window.history.pushState(null, '', path);
  return browser.open(path);
}

test.each([
  ['finished on its last step', ['Get started', 'Continue', 'I’ll add decks later']],
  ['skipped on its second step', ['Get started', 'Skip setup']],
  ['skipped after going back', ['Get started', 'Back', 'Skip setup']],
])('once setup is %s, the browser’s Back leaves the app, and Forward stays on Home', async (_, presses) => {
  const user = userEvent.setup();
  const browser = newBrowser();
  openAfter('/before', browser, '/notes');
  await heading(welcome);
  for (const name of presses) await user.click(await screen.findByRole('button', { name }));
  await findApp();
  await waitFor(() => expect(currentPath()).toBe('/'));

  window.history.forward();
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(currentPath()).toBe('/');
  expect(queryApp()).toBeInTheDocument();
  window.history.back();

  await waitFor(() => expect(currentPath()).toBe('/before'));
});

test('going back while a choice is being saved stays on the step gone back to', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.open();
  await heading(welcome);
  await user.click(button('Get started'));
  await heading(mode);
  const release = browser.hold();
  await user.click(button('Continue'));

  window.history.back();
  await heading(welcome);
  await act(async () => release());

  await waitFor(() => expect(button('Get started')).toBeEnabled());
  expect(screen.getByRole('heading', { name: welcome })).toBeInTheDocument();
});

test('a choice saved just as the browser goes back doesn’t move setup on from the step gone back to', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  openAfter('/before', browser, '/notes');
  await heading(welcome);
  await user.click(button('Get started'));
  await heading(mode);
  const release = browser.hold();
  await user.click(button('Continue'));
  // The browser has moved by now, and the page hasn't yet drawn the step moved to.
  window.addEventListener('popstate', release, { once: true });

  window.history.back();

  await heading(welcome);
  await waitFor(() => expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'autopilot' }));
  await waitFor(() => expect(button('Get started')).toBeEnabled());
  expect(dots()).toHaveAccessibleName('Step 1 of 3');
  window.history.back();
  await waitFor(() => expect(currentPath()).toBe('/before'));
});

test('a save that failed on one step isn’t said on the step gone back to', async () => {
  const user = userEvent.setup();
  const browser = newBrowser();
  browser.open();
  await heading(welcome);
  await user.click(button('Get started'));
  await heading(mode);
  browser.refuseNext('changeAiMode');
  await user.click(button('Continue'));
  await screen.findByRole('alert');

  await user.click(button('Back'));

  await heading(welcome);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('counts a subject still typed as added, and makes its deck', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);
  const field = screen.getByRole('textbox', { name: 'Add a subject' });

  await user.type(field, '   ');
  expect(button('Create decks')).toBeDisabled();
  await user.type(field, 'Organic chemistry');
  expect(button('Create 1 deck')).toBeEnabled();
  await user.click(button('Biology'));
  await user.click(button('Create 2 decks'));

  await findApp();
  await waitFor(() => expect(sidebarDecks().sort()).toEqual(['Biology', 'Organic chemistry']));
});

test('counts a subject added in setup as text to lose, on any step, until its deck is made', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);
  await user.type(screen.getByRole('textbox', { name: 'Add a subject' }), 'Organic chemistry{Enter}');
  expect(typedText()).toBe('lost');
  await user.click(button('Back'));
  await heading(mode);
  expect(typedText()).toBe('lost');

  await user.click(button('Continue'));
  await user.click(await screen.findByRole('button', { name: 'Create 1 deck' }));
  await findApp();
  expect(typedText()).toBe('kept');
});

test('counts a subject typed that is already picked once', async () => {
  const browser = newBrowser();
  const user = await openDecks(browser);
  await user.click(button('Biology'));

  await user.type(screen.getByRole('textbox', { name: 'Add a subject' }), 'biology');
  await user.click(button('Create 1 deck'));

  await findApp();
  await waitFor(() => expect(sidebarDecks()).toEqual(['Biology']));
});

/** Continues on Autopilot, goes back, picks Copilot, and moves on with the browser's Forward. */
async function moveForwardOnCopilot(browser: ReturnType<typeof newBrowser>, before = () => {}) {
  const user = await openDecks(browser);
  await user.click(button('Back'));
  await heading(mode);
  await user.click(screen.getByRole('radio', { name: 'Copilot' }));
  before();
  window.history.forward();
  await heading(decks);
  return user;
}

test('saves a mode changed on the way back when the browser’s Forward leaves its step', async () => {
  const browser = newBrowser();

  await moveForwardOnCopilot(browser);

  await waitFor(() => expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'copilot' }));
});

test('says so when a mode left by Forward can’t be saved, and saves it before setup finishes', async () => {
  const browser = newBrowser();
  const user = await moveForwardOnCopilot(browser, () => browser.refuseNext('changeAiMode'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save your choice. Try again.');
  expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'autopilot' });

  await user.click(button('I’ll add decks later'));

  await findApp();
  expect(settings(browser.db, browser.ada)).toMatchObject({ aiMode: 'copilot', onboardingCompleted: true });
});
