import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { allNotes, createDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { editorPage, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { signedIn } from './test/signedIn';
import { saveSession } from './auth/session';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

const other = 'uid-2';

let db: Database;

beforeEach(async () => {
  await signedIn();
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
});

afterEach(() => {
  jest.useRealTimers();
});

function seedNote(userId: string, id: string, title: string, text = '', fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId, contentType: 'note', title, content: text, tags: [], ...fields });
}

// Relates an anchor that mentions `when` to the candidates titled `related`, as the presets reply.
function modelRelating(related: string[], when = '') {
  network.model = (preset, prompt) => {
    const anchor = prompt.slice(0, prompt.indexOf('Candidate notes'));
    const candidates = [...prompt.matchAll(/^(\d+): (?:### )?(.+)$/gm)].map(([, index, title]) => ({ index: Number(index), title }));
    const picked = anchor.includes(when) ? candidates.filter((candidate) => related.includes(candidate.title)) : [];
    if (preset === 'relate-recall') return JSON.stringify({ indices: picked.map((candidate) => candidate.index) });
    if (preset === 'relate-rerank')
      return JSON.stringify({
        matches: picked.map(({ index, title }) => ({
          index,
          relationType: 'same_domain',
          confidence: 0.9,
          explanation: `${title} is part of the same topic.`,
        })),
      });
    return '';
  };
}

const completions = (preset?: string) =>
  network.requests.filter((r) => r.url.pathname.endsWith('/ai/completion') && (!preset || r.body?.preset === preset));
const prompt = (request: { body: any }) => request.body.messages[0].content as string;

// Only the pause timer is faked; the editor's page and its messages keep real time.
function fakePauses() {
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });
}

async function openCapture() {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  await editorPage();
  fakePauses();
}

async function pause(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

// Types the note's body and waits until the form has it, so a pause starts from the last keystroke.
async function type(text: string) {
  await typeInEditor(text);
  await act(async () => {
    for (let i = 0; i < 50; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

const suggestion = (title: string) => screen.queryByRole('button', { name: `Link ${title}` });

test('a two-second pause in typing suggests links from the user’s own notes only', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle', 'The citric acid cycle runs in the matrix.');
  seedNote(user.id, 'golgi', 'Golgi apparatus', 'Packages proteins.');
  seedNote(user.id, 'cristae', 'Cristae', 'Folds of the inner membrane.', { isArchived: true });
  seedNote(other, 'theirs', 'Electron transport chain', 'Someone else’s note.');
  modelRelating(['Krebs cycle', 'Golgi apparatus', 'Cristae', 'Electron transport chain']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes and their own DNA.');
  await pause(1900);
  expect(completions()).toEqual([]);

  await pause(100);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  expect(suggestion('Golgi apparatus')).toBeVisible();
  expect(screen.getByText('Dashed items are suggestions. Tap to add.')).toBeVisible();
  expect(suggestion('Cristae')).toBeNull();
  expect(suggestion('Electron transport chain')).toBeNull();

  const [recall] = completions('relate-recall');
  expect(prompt(recall)).toContain('### Mitochondria\nMitochondria have two membranes and their own DNA.');
  expect(prompt(recall)).toContain('Krebs cycle');
  expect(prompt(recall)).toContain('Golgi apparatus');
  const [rerank] = completions('relate-rerank');
  expect(prompt(rerank)).toContain('The citric acid cycle runs in the matrix.');
  const sent = JSON.stringify(completions().map((r) => r.body));
  expect(sent).not.toContain('Electron transport chain');
  expect(sent).not.toContain('Someone else');
  expect(sent).not.toContain('Cristae');
  expect(completions('relate-recall')).toHaveLength(1);
  expect(completions('relate-rerank')).toHaveLength(1);
});

test('typing a sentence asks once, and asks again only when the note changes substantially', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  modelRelating(['Krebs cycle']);
  await openCapture();

  const sentence = 'The inner membrane folds into cristae to hold more ATP synthase';
  const words = sentence.split(' ');
  for (let i = 1; i <= words.length; i++) {
    await type(words.slice(0, i).join(' '));
    await pause(400);
  }
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  expect(completions('relate-recall')).toHaveLength(1);

  await type(`${sentence} too.`);
  await pause(5000);
  expect(completions('relate-recall')).toHaveLength(1);

  await type('Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
  await pause(2000);
  await waitFor(() => expect(completions('relate-recall')).toHaveLength(2));
});

test('a tapped suggestion is saved as the web’s [[noteId|title]] link, which the editor reads back', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  seedNote(user.id, 'golgi', 'Golgi apparatus');
  modelRelating(['Krebs cycle', 'Golgi apparatus']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());
  await fireEvent.press(suggestion('Krebs cycle')!);
  await waitFor(() => expect(screen.getByLabelText('Linked to Krebs cycle')).toBeVisible());
  expect(suggestion('Krebs cycle')).toBeNull();

  jest.useRealTimers();
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled());
  await fireEvent.press(save);

  const saved = () => allNotes(db, user.id).find((note) => note.title === 'Mitochondria');
  await waitFor(() => expect(saved()).toBeDefined());
  expect(saved()!.content).toBe('Mitochondria have two membranes. [[krebs|Krebs cycle]]');

  await renderRouter('./src/app', { initialUrl: `/note/${saved()!.id}` });
  const page = await editorPage();
  const link = page.document.querySelector('[data-note-id="krebs"]');
  expect(link?.textContent).toBe('Krebs cycle');
});

test('a suggestion left untapped is not saved', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  modelRelating(['Krebs cycle']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Krebs cycle')).toBeVisible());

  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(2));
  expect(allNotes(db, user.id).find((note) => note.title === 'Mitochondria')!.content).toBe('Mitochondria have two membranes.');
});

test('offline, capture shows the banner and asks nothing, then nothing for that note once back online', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  modelRelating(['Krebs cycle']);
  setOffline(true);
  await openCapture();

  expect(
    await screen.findByText('Offline. AI drafting is off. Your card saves on this phone and syncs when you’re back online.'),
  ).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(5000);

  await act(async () => setOffline(false));
  await waitFor(() => expect(screen.queryByText(/^Offline\./)).toBeNull());
  await type('Mitochondria have two membranes, and the inner one folds into cristae for ATP synthase.');
  await pause(5000);

  expect(completions()).toEqual([]);
  expect(suggestion('Krebs cycle')).toBeNull();
});

test('a note typed before the phone drops offline asks nothing once it reconnects', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  modelRelating(['Krebs cycle']);
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(1000);
  await act(async () => setOffline(true));
  expect(await screen.findByText(/^Offline\./)).toBeVisible();
  await act(async () => setOffline(false));
  await pause(5000);
  await type('Mitochondria have two membranes, and the inner one folds into cristae for ATP synthase.');
  await pause(5000);

  expect(completions()).toEqual([]);
});

test('a reply that arrives after the user rewrote the note adds no suggestions for the old text', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  modelRelating(['Krebs cycle'], 'Mitochondria');
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(completions('relate-recall')).toHaveLength(1));
  await type('Photosynthesis turns light, water and carbon dioxide into sugar.');
  await act(async () => release());
  await pause(1000);
  expect(suggestion('Krebs cycle')).toBeNull();

  await pause(1000);
  await waitFor(() => expect(completions('relate-recall')).toHaveLength(2));
  expect(suggestion('Krebs cycle')).toBeNull();
});

test('a reply that arrives after the user left capture is dropped', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  modelRelating(['Krebs cycle']);
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  const errors = jest.spyOn(console, 'error');
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(completions('relate-recall')).toHaveLength(1));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(openPages.size).toBe(0));
  await act(async () => release());
  await pause(2000);

  expect(completions('relate-rerank')).toEqual([]);
  expect(screen).toHavePathname('/');
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

test('a note is not sent when capture closes while the sign-in is being refreshed', async () => {
  await saveSession({ user, idToken: 'expiring-id-token', refreshToken: network.validRefreshToken, expiresAt: Date.now() + 30_000 });
  seedNote(user.id, 'krebs', 'Krebs cycle');
  modelRelating(['Krebs cycle']);
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(network.requests.some((r) => r.url.pathname.endsWith('/authenticate/refresh'))).toBe(true));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(openPages.size).toBe(0));
  await act(async () => release());
  await pause(2000);

  expect(completions()).toEqual([]);
});

test('a suggested note with no title is linked as Untitled note', async () => {
  seedNote(user.id, 'untitled', '', 'The citric acid cycle runs in the matrix.');
  modelRelating(['Untitled note']);
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(suggestion('Untitled note')).toBeVisible());
  await fireEvent.press(suggestion('Untitled note')!);
  await waitFor(() => expect(screen.getByLabelText('Linked to Untitled note')).toBeVisible());

  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(2));
  expect(allNotes(db, user.id).find((note) => note.title === 'Mitochondria')!.content).toBe(
    'Mitochondria have two membranes. [[untitled|Untitled note]]',
  );
});

test('an AI error leaves capture working by hand', async () => {
  seedNote(user.id, 'krebs', 'Krebs cycle');
  network.modelFails = true;
  await openCapture();

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(completions('relate-recall')).toHaveLength(1));

  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(2));
  expect(screen).toHavePathname('/');
});

test('recall is sent the user’s 2000 most recently updated notes and no more', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'queueMicrotask'] });
  db.transaction((tx) => {
    for (let i = 0; i <= 2000; i++) {
      jest.setSystemTime(Date.parse('2026-03-01T09:00:00.000Z') + i * 1000);
      createDocument(tx, { id: `n${i}`, userId: user.id, contentType: 'note', title: `Note ${i}`, content: '', tags: [] });
    }
  });
  jest.useRealTimers();
  network.model = (preset) => (preset === 'relate-recall' ? JSON.stringify({ indices: [] }) : '');
  await openCapture();

  await type('Mitochondria have two membranes.');
  await pause(2000);
  await waitFor(() => expect(completions('relate-recall')).toHaveLength(1));

  const titles = [...prompt(completions('relate-recall')[0]).matchAll(/^\d+: (.+)$/gm)].map(([, title]) => title);
  expect(titles).toHaveLength(2000);
  expect(titles).not.toContain('Note 0');
  expect(titles[0]).toBe('Note 2000');
});
