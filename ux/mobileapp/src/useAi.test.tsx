import { createDocument, createNote, settings, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';
import { Linking } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { forgetFirstSync } from './sync/firstSync';
import { editorPage, selectInEditor, tapEditor, typeAtCursor, typeInEditor } from './test/editorPage';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const QUESTION = 'May AI read your notes?';
const settingsId = `settings-${user.id}`;

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  db.run(sql`delete from deck_suggestions`);
  server = network.server = contentServer();
  network.suggest = () => ({ deckId: 'cells', tags: [] });
  network.nearest = () => ['krebs'];
  network.model = () => '';
  network.agent = ({ messages }) => ({ tokens: [`Heard: ${messages.at(-1)!.content}`] });
});

function twoNotes() {
  createDocument(db, { id: 'cells', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  createNote(db, user.id, 'mito', { title: 'Mitochondria', content: 'The matrix holds the enzymes.', tags: [], topicId: null });
  createNote(db, user.id, 'krebs', { title: 'Krebs cycle', content: 'Runs in the matrix.', tags: [], topicId: 'cells' });
}

const sentToAi = () => network.requests.map(({ url }) => url.pathname).filter((path) => /\/(ai\/completion|notes\/related)/.test(path));
const question = () => screen.queryByRole('header', { name: QUESTION });
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
const home = () => screen.findByRole('header', { name: 'Memory Lab' });
const answer = () => settings(db, user.id)?.useAi;

async function open(url = '/') {
  await renderRouter('./src/app', { initialUrl: url });
  jest.useRealTimers();
}

async function off(url: string) {
  await signedIn({ useAi: false });
  twoNotes();
  await open(url);
}

// The editor's page loads on the faked timers.
async function offInEditor() {
  await signedIn({ useAi: false });
  twoNotes();
  await renderRouter('./src/app', { initialUrl: '/note/mito' });
  await editorPage();
  await tapEditor();
}

describe('asking', () => {
  test('someone with an account is asked before Home, and told what is sent, to whom and what for', async () => {
    await signedIn({ useAi: undefined });
    twoNotes();

    await open();

    expect(await screen.findByRole('header', { name: QUESTION })).toBeVisible();
    expect(screen.getByText(/^Your notes, decks, tags and pages/)).toBeVisible();
    expect(screen.getByText(/Microsoft Azure/)).toBeVisible();
    expect(screen.getByText(/^To suggest decks, tags and links/)).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Home' })).toBeNull();
    expect(sentToAi()).toEqual([]);
  });

  test('the privacy policy opens from the question', async () => {
    const visited: string[] = [];
    jest.spyOn(Linking, 'openURL').mockImplementation(async (url) => void visited.push(url));
    await signedIn({ useAi: undefined });
    await open();

    await fireEvent.press(await screen.findByRole('link', { name: 'Privacy Policy' }));

    expect(visited).toEqual(['https://www.memorylab.co/privacy-policy']);
  });

  test.each([
    ['Use AI', true],
    ['Not now', false],
  ])('“%s” opens Home, and reaches the person’s other devices', async (name, useAi) => {
    await signedIn({ useAi: undefined });
    await open();

    await press(name);

    expect(await home()).toBeVisible();
    await waitFor(() => expect(server.get(settingsId)).toMatchObject({ useAi, onboardingCompleted: true }));
  });

  test.each([true, false])('someone who answered %s on another phone isn’t asked on this one', async (useAi) => {
    await signedIn({ useAi: undefined });
    forgetFirstSync(db, user.id);
    server.save({ id: settingsId, contentType: 'settings', onboardingCompleted: true, useAi });

    await open();

    expect(await home()).toBeVisible();
    expect(question()).toBeNull();
  });

  test('the question goes away once an answer from another phone arrives', async () => {
    await signedIn({ useAi: undefined });
    await open();
    expect(await screen.findByRole('header', { name: QUESTION })).toBeVisible();

    server.save({ id: settingsId, contentType: 'settings', onboardingCompleted: true, useAi: false, updatedAt: Date.now() + 1000 });
    // A reconnect makes the phone sync.
    await act(async () => setOffline(false));

    expect(await home()).toBeVisible();
  });

  test('a sync that drops the answer leaves the app open, with AI off', async () => {
    await signedIn();
    twoNotes();
    await open('/note/mito');
    await button('Study AI');

    server.save({ id: settingsId, contentType: 'settings', onboardingCompleted: true, useAi: undefined, updatedAt: Date.now() + 1000 });
    await act(async () => setOffline(false));
    await waitFor(() => expect(answer()).toBeUndefined());

    expect(screen).toHavePathname('/note/mito');
    await press('Study AI');
    expect(await screen.findByText('AI is off, so Study AI can’t answer.')).toBeVisible();
  });
});

describe('a new account', () => {
  beforeEach(() => signedIn({ onboarded: false, useAi: undefined }));

  test('is asked before setup, which then asks how AI files notes', async () => {
    await open();
    await press('Use AI');

    expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
    await press('Get started');
    expect(await screen.findByRole('header', { name: 'How should AI file your new notes?' })).toBeVisible();
  });

  test('that says no has a setup that leaves AI out', async () => {
    await open();
    await press('Not now');

    expect(await screen.findByRole('header', { name: 'Welcome to Memory Lab' })).toBeVisible();
    expect(screen.queryByText(/\bAI\b/)).toBeNull();
    await press('Get started');
    expect(await screen.findByRole('header', { name: 'What are you learning?' })).toBeVisible();
  });
});

describe('with AI off', () => {
  test('+ opens the note form, and a note is written and saved with nothing sent to AI', async () => {
    await off('/');
    await press('New note');
    await waitFor(() => expect(screen).toHavePathname('/capture'));
    await editorPage();

    await fireEvent.changeText(screen.getByLabelText('Title'), 'Glycolysis');
    await typeInEditor('Glycolysis splits glucose into two pyruvate molecules in the cytosol.');
    // Longer than the pause the AI is asked after.
    await act(() => new Promise((resolve) => setTimeout(resolve, 2500)));
    await waitFor(async () => expect(await button('Save')).toBeEnabled());
    await press('Save');

    await waitFor(() => expect(screen).not.toHavePathname('/capture'));
    expect(sentToAi()).toEqual([]);
  });

  test('Study AI says why it can’t answer, until AI is turned on there', async () => {
    await off('/note/mito');
    await press('Study AI');
    expect(await screen.findByText('AI is off, so Study AI can’t answer.')).toBeVisible();
    await fireEvent.changeText(screen.getByLabelText('Message'), 'What is it?');
    expect(await button('Send')).toBeDisabled();

    await press('Turn on AI');

    await waitFor(async () => expect(await button('Send')).toBeEnabled());
    expect(screen.queryByText('AI is off, so Study AI can’t answer.')).toBeNull();
    await press('Send');
    expect(await screen.findByText(/^Heard: /)).toBeVisible();
    await waitFor(() => expect(server.get(settingsId)).toMatchObject({ useAi: true }));
  });

  test('a question asked from search waits for AI to be turned on', async () => {
    await off('/search');
    await fireEvent.changeText(screen.getByLabelText('Search notes'), 'osmosis');
    await press('Ask Study AI about “osmosis”');
    expect(await screen.findByText('AI is off, so Study AI can’t answer.')).toBeVisible();
    // Study AI would have loaded and asked by now.
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(sentToAi()).toEqual([]);

    await press('Turn on AI');

    expect(await screen.findByText('Heard: osmosis')).toBeVisible();
  });

  test.each(['/note/mito', '/deck/cells'])('%s says why there is no quiz', async (url) => {
    await off(url);

    expect(await button('Quiz me')).toBeDisabled();
    expect(screen.getByText('AI is off, so there are no quizzes.')).toBeVisible();
    await press('Turn on AI');

    await waitFor(async () => expect(await button('Quiz me')).toBeEnabled());
  });

  test('a quiz that is open writes no questions', async () => {
    await off(`/quiz?scope=${encodeURIComponent(JSON.stringify({ kind: 'note', noteId: 'krebs' }))}`);

    expect(await screen.findByText('AI is off, so there are no quizzes.')).toBeVisible();
    expect(sentToAi()).toEqual([]);
  });

  test('Ask AI says why it can’t rewrite the text selected', async () => {
    await offInEditor();
    await selectInEditor('The matrix');
    await waitFor(async () => expect(await button('Ask AI')).toBeEnabled());
    await press('Ask AI');

    const panel = within(await screen.findByTestId('ask-ai'));
    expect(panel.getByText('AI is off, so it can’t rewrite this.')).toBeVisible();
    expect(panel.getByRole('button', { name: 'Simplify' })).toBeDisabled();
    await fireEvent.press(panel.getByRole('button', { name: 'Turn on AI' }));

    await waitFor(() => expect(panel.getByRole('button', { name: 'Simplify' })).toBeEnabled());
  });

  test('linking a note offers matches by title, and says why there are none by meaning', async () => {
    await offInEditor();
    await typeAtCursor('[[Krebs');

    const picker = within(await screen.findByTestId('link-picker'));
    expect(await picker.findByRole('button', { name: 'Link to Krebs cycle, Cell Biology' })).toBeVisible();
    expect(picker.getByText('AI is off, so related notes are too.')).toBeVisible();
    expect(sentToAi()).toEqual([]);
  });

  test('connecting a note says why no related notes show', async () => {
    await off('/connect/mito');

    expect(await screen.findByText('AI is off, so related notes don’t show. You can still search.')).toBeVisible();
    expect(sentToAi()).toEqual([]);
    await press('Turn on AI');

    expect(await button('Connect Krebs cycle')).toBeVisible();
  });

  test('Ungrouped suggests no decks, those kept from before included', async () => {
    await signedIn();
    twoNotes();
    await open('/all-notes');
    await press(/^Ungrouped/);
    expect(await button('Move Mitochondria to Cell Biology')).toBeVisible();
    const sent = sentToAi().length;

    server.save({ ...settings(db, user.id)!, useAi: false, updatedAt: Date.now() + 1000 });
    await act(async () => setOffline(false));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Move Mitochondria to Cell Biology' })).toBeNull());
    expect(screen.getByText('AI is off, so it suggests no decks. You can still move notes to a deck yourself.')).toBeVisible();
    expect(sentToAi()).toHaveLength(sent);
  });
});

describe('the switch in Profile', () => {
  const aiSwitch = () => screen.findByRole('switch', { name: 'Use AI' });

  test('turns AI off, which hides how AI files new notes, and on again', async () => {
    await signedIn();
    await open('/profile');
    expect(await aiSwitch()).toBeChecked();
    expect(screen.getByRole('button', { name: /^AI for new notes/ })).toBeVisible();

    await fireEvent.press(await aiSwitch());

    expect(await aiSwitch()).not.toBeChecked();
    expect(screen.queryByRole('button', { name: /^AI for new notes/ })).toBeNull();
    await waitFor(() => expect(server.get(settingsId)).toMatchObject({ useAi: false }));

    await fireEvent.press(await aiSwitch());

    expect(await aiSwitch()).toBeChecked();
    await waitFor(() => expect(server.get(settingsId)).toMatchObject({ useAi: true }));
  });
});
