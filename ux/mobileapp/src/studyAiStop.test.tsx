import { createDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, network, speech, user, type AgentReply, type AgentRequest } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const FAILED = 'Study AI couldn’t answer. Try again.';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

const asked: AgentRequest[] = [];
const never = new Promise<void>(() => {});

function model(answer: (message: string) => AgentReply) {
  asked.length = 0;
  network.model = (preset) => (preset === 'thread-title' ? 'Words' : '');
  network.agent = (request) => {
    asked.push(request);
    return answer(request.messages.at(-1)!.content ?? '');
  };
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const field = () => screen.getByLabelText('Message');
const conversation = () => within(screen.getByLabelText('Conversation'));
const stopButton = () => screen.queryByRole('button', { name: 'Stop answering' });

async function openStudyAi() {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');
  await screen.findByLabelText('Message');
}

async function send(message: string) {
  await fireEvent.changeText(field(), message);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
}

async function stop() {
  await waitFor(() => expect(stopButton()).toBeEnabled());
  await press('Stop answering');
}

/** Puts a finger on a button, and returns what lifts it, as the phone tells the button of each. */
async function touch(button: ReturnType<typeof screen.getByRole>) {
  const event = { persist() {}, currentTarget: { measure() {} }, nativeEvent: { pageX: 0, pageY: 0, timestamp: 0 }, dispatchConfig: {} };
  await fireEvent(button, 'responderGrant', event);
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  return () => fireEvent(button, 'responderRelease', event);
}

test('while Study AI answers, Stop is in the place of Send, and keeps what is written so far', async () => {
  model(() => ({ tokens: ['Plants make sugar ', 'from light'], until: never }));
  await openStudyAi();
  expect(stopButton()).toBeNull();

  await send('What is photosynthesis?');
  await screen.findByText('Plants make sugar from light');
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  await stop();

  expect(await screen.findByRole('button', { name: 'Send' })).toBeVisible();
  expect(stopButton()).toBeNull();
  expect(conversation().getByText('What is photosynthesis?')).toBeVisible();
  expect(conversation().getByText('Plants make sugar from light')).toBeVisible();
  expect(screen.queryByText('Writing the answer…')).toBeNull();
  expect(screen.queryByText(FAILED)).toBeNull();
  expect(field()).toHaveDisplayValue('');
});

test('the next message is answered below what was kept of the one stopped', async () => {
  model((message) => (message.includes('terse') ? { tokens: ['Drafted terse.'] } : { tokens: ['Drafting lac'], until: never }));
  await openStudyAi();
  await send('Add the word laconic');
  await screen.findByText('Drafting lac');
  await fireEvent.changeText(field(), 'Add the word terse');
  await stop();

  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');

  await screen.findByText('Drafted terse.');
  const shown = JSON.stringify(screen.toJSON());
  const places = ['Add the word laconic', 'Drafting lac', 'Add the word terse', 'Drafted terse.'].map((text) => shown.indexOf(text));
  expect(Math.min(...places)).toBeGreaterThan(-1);
  expect(places).toEqual([...places].sort((a, b) => a - b));
});

test('stopped before it writes anything, the message stays in the conversation with no error', async () => {
  model(() => ({ tokens: [], until: never }));
  await openStudyAi();
  await send('What is photosynthesis?');
  await waitFor(() => expect(asked).toHaveLength(1));

  await stop();

  expect(await screen.findByRole('button', { name: 'Send' })).toBeVisible();
  expect(conversation().getByText('What is photosynthesis?')).toBeVisible();
  expect(screen.queryByText('Thinking…')).toBeNull();
  expect(screen.queryByText(FAILED)).toBeNull();
});

test('what was kept stays with its conversation', async () => {
  model((message) => (message === 'Hi' ? { tokens: ['Hello.'] } : { tokens: ['Half an ans'], until: never }));
  await openStudyAi();
  await send('Hi');
  await screen.findByText('Hello.');
  await press('Close');
  await press('New note');
  await screen.findByText('What do you want to ask or remember?');
  await send('What is photosynthesis?');
  await screen.findByText('Half an ans');
  await stop();
  await screen.findByRole('button', { name: 'Send' });

  await waitFor(() => expect(screen.getByRole('button', { name: 'Words' })).toBeEnabled());
  await press('Words');
  await fireEvent.press((await screen.findAllByRole('button', { name: /^Words, / })).at(-1)!);

  expect(await screen.findByText('Hello.')).toBeVisible();
  expect(screen.queryByText('Half an ans')).toBeNull();
});

test('the reply to approved changes can be stopped once they are made, with Undo', async () => {
  createDocument(db, { id: 'n-naps', userId: user.id, contentType: 'note', title: 'Naps', content: 'Short.', tags: [] });
  const tag = { id: 'call_1', name: 'update_note', arguments: JSON.stringify({ id: 'n-naps', addTags: ['rest'] }) };
  model((message) => (message === 'Tag it' ? { toolCalls: [tag] } : { tokens: ['I tagged'], until: never }));
  await openStudyAi();
  await send('Tag it');
  await screen.findByLabelText('1 change to review');

  await press('Apply 1 change');
  await screen.findByText('I tagged');
  await stop();

  expect(await screen.findByRole('button', { name: 'Undo' })).toBeVisible();
  expect(screen.getByLabelText('1 change applied')).toBeVisible();
  expect(screen.getByText('I tagged')).toBeVisible();
  expect(screen.queryByText(FAILED)).toBeNull();
});

test('dictation of the next message has its own Stop, which leaves the answer going', async () => {
  let finish!: () => void;
  model(() => ({ tokens: ['Plants make sugar.'], until: new Promise((resolve) => (finish = resolve)) }));
  await openStudyAi();
  await send('What is photosynthesis?');
  await screen.findByText('Plants make sugar.');
  await press('Dictate');
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('And in the dark'));

  await press('Stop');

  expect(stopButton()).toBeEnabled();
  expect(field()).toHaveDisplayValue('And in the dark');
  await act(async () => finish());
  expect(await screen.findByRole('button', { name: 'Send' })).toBeEnabled();
});

test('a finger lifted from Stop once the answer has ended leaves what is typed next unsent', async () => {
  let finish!: () => void;
  model(() => ({ tokens: ['Plants make sugar.'], until: new Promise((resolve) => (finish = resolve)) }));
  await openStudyAi();
  await send('What is photosynthesis?');
  await screen.findByText('Plants make sugar.');
  await fireEvent.changeText(field(), 'And in the');
  await waitFor(() => expect(stopButton()).toBeEnabled());

  const lift = await touch(stopButton()!);
  await act(async () => finish());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await lift();

  expect(field()).toHaveDisplayValue('And in the');
  expect(asked).toHaveLength(1);
});

test('a finger lifted from Stop stops the answer', async () => {
  model(() => ({ tokens: ['Plants make sugar'], until: never }));
  await openStudyAi();
  await send('What is photosynthesis?');
  await screen.findByText('Plants make sugar');
  await waitFor(() => expect(stopButton()).toBeEnabled());

  const lift = await touch(stopButton()!);
  await lift();

  expect(await screen.findByRole('button', { name: 'Send' })).toBeVisible();
});
