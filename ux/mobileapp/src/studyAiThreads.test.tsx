import extensionThread from '@memorylab/agent/test/extensionThread.json';
import { type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, contentServer, network, speech, user, type AgentRequest, type AgentReply, type ContentServer } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

const QUESTION = 'What do you want to ask or remember?';
const DAY = 24 * 60 * 60 * 1000;

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  server = network.server = contentServer();
});

const asked: AgentRequest[] = [];

// The model answers each message it is sent with what `answer` gives for it.
function model(answer: (message: string) => AgentReply) {
  asked.length = 0;
  network.agent = (request) => {
    asked.push(request);
    const last = request.messages.at(-1)!;
    return answer(last.role === 'user' ? (last.content ?? '') : '');
  };
  network.model = (preset, prompt) => (preset === 'thread-title' && prompt.includes('laconic') ? 'The word laconic' : '');
}

function held() {
  let release!: () => void;
  const until = new Promise<void>((resolve) => (release = resolve));
  return { until, release };
}

/** A thread another device saved, as the content API holds it, changed `daysAgo` days ago. */
function savedElsewhere(fields: { id: string; name: string }, daysAgo: number) {
  server.save({ ...extensionThread, userId: user.id, ...fields, updatedAt: Date.now() - daysAgo * DAY });
}

// expo-router's renderRouter fakes the timers, and a wait would then run out before the agent's real work is done.
async function openStudyAi() {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await screen.findByText(QUESTION);
}

async function send(message: string) {
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
}

const earlier = () => screen.findByLabelText('Earlier conversations');

const threads = () => db.select().from(content).all().filter((row) => row.contentType === 'thread' && row.userId === user.id);

test('the thread title opens earlier conversations, newest first, with those started on the web', async () => {
  savedElsewhere({ id: 'web-older', name: 'Older chat' }, 9);
  savedElsewhere({ id: 'web-yesterday', name: 'Azure chat' }, 1);
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await openStudyAi();
  await send('Add the word laconic');
  await screen.findByText('Heard: Add the word laconic');

  await fireEvent.press(await screen.findByRole('button', { name: 'The word laconic' }));

  const rows = within(await earlier()).getAllByRole('button', { name: /, / });
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveAccessibleName(/^The word laconic, Today/);
  expect(rows[1]).toHaveAccessibleName(/^Azure chat, Yesterday/);
  expect(rows[2]).toHaveAccessibleName(/^Older chat/);
});

test('a conversation chosen shows its messages in place of the one on screen, and the next message continues it', async () => {
  savedElsewhere({ id: extensionThread.id, name: 'Azure chat' }, 1);
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await openStudyAi();
  await send('Add the word laconic');
  await screen.findByText('Heard: Add the word laconic');

  await fireEvent.press(await screen.findByRole('button', { name: 'The word laconic' }));
  await fireEvent.press(within(await earlier()).getByRole('button', { name: /^Azure chat/ }));

  expect(await screen.findByText('Azure VMs are virtual machines.')).toBeVisible();
  expect(screen.getByText('What are Azure VMs?')).toBeVisible();
  expect(screen.queryByText('Heard: Add the word laconic')).toBeNull();
  expect(screen.getByRole('header', { name: 'Azure chat' })).toBeVisible();

  await send('Where do they run?');

  expect(await screen.findByText('Heard: Where do they run?')).toBeVisible();
  expect(screen.getByText('Azure VMs are virtual machines.')).toBeVisible();
  expect(asked.at(-1)!.messages.filter((message) => message.role === 'user').map((message) => message.content)).toEqual([
    'What are Azure VMs?',
    'Save that as a note',
    'Where do they run?',
  ]);
  expect(threads()).toHaveLength(2);
  await waitFor(() => expect(server.get(extensionThread.id)!.checkpoint).not.toBe(extensionThread.checkpoint));
});

test('earlier conversations open before the first message', async () => {
  savedElsewhere({ id: extensionThread.id, name: 'Azure chat' }, 1);
  await openStudyAi();

  await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));
  await fireEvent.press(within(await earlier()).getByRole('button', { name: /^Azure chat/ }));

  expect(await screen.findByText('Azure VMs are virtual machines.')).toBeVisible();
  expect(screen.queryByText(QUESTION)).toBeNull();
});

test('the thread title closes the list again, back to the conversation', async () => {
  savedElsewhere({ id: extensionThread.id, name: 'Azure chat' }, 1);
  await openStudyAi();

  await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));
  await earlier();
  await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));

  expect(screen.queryByLabelText('Earlier conversations')).toBeNull();
  expect(screen.getByText(QUESTION)).toBeVisible();
});

test('with no earlier conversations, the list says so', async () => {
  await openStudyAi();

  await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));

  expect(within(await earlier()).getByText('No earlier conversations')).toBeVisible();
});

test('the thread title waits while a reply is on its way', async () => {
  savedElsewhere({ id: extensionThread.id, name: 'Azure chat' }, 1);
  const reply = held();
  model((message) => ({ tokens: [`Heard: ${message}`], until: reply.until }));
  await openStudyAi();

  await send('Add the word laconic');
  await screen.findByText('Heard: Add the word laconic');

  const title = await screen.findByRole('button', { name: 'The word laconic' });
  expect(title).toBeDisabled();
  await act(async () => reply.release());
  await waitFor(() => expect(screen.getByRole('button', { name: 'The word laconic' })).toBeEnabled());
});

test('dictation still starting as the list opens never listens', async () => {
  savedElsewhere({ id: extensionThread.id, name: 'Azure chat' }, 1);
  const permission = held();
  speech.permissionHeld = permission.until;
  await openStudyAi();

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));
  await act(async () => permission.release());

  await waitFor(() => expect(speech.permissionRequests).toBe(1));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(speech.startedWith).toHaveLength(0);
  expect(speech.listening).toBe(false);
  expect(screen.getByLabelText('Earlier conversations')).toBeVisible();
});

test('dictation still starting as a conversation is chosen never listens in the one chosen, and Dictate then starts afresh', async () => {
  savedElsewhere({ id: extensionThread.id, name: 'Azure chat' }, 1);
  const permission = held();
  speech.permissionHeld = permission.until;
  await openStudyAi();

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));
  await fireEvent.press(within(await earlier()).getByRole('button', { name: /^Azure chat/ }));
  expect(await screen.findByText('Azure VMs are virtual machines.')).toBeVisible();
  await act(async () => permission.release());

  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(speech.startedWith).toHaveLength(0);
  expect(speech.listening).toBe(false);
  expect(screen.getByRole('button', { name: 'Dictate' })).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Where do they run?', true));
  await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
  expect(screen.getByLabelText('Message').props.value).toBe('Where do they run?');
});
