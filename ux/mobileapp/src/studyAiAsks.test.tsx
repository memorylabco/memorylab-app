import { createStudyAgent, databaseStorage } from '@memorylab/agent';
import { getDocument, openDatabase, storePull, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { openDriver } from './storage/nodeDriver';
import { acceptIdToken, network, speech, user, type AgentRequest } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

// Storage and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

const asked: AgentRequest[] = [];
const question = (text: string) => [{ id: `ask-${text}`, name: 'ask_user', arguments: JSON.stringify({ question: text }) }];

/** The model asks which deck when it is told to move something, and otherwise says what it last heard. */
function model() {
  asked.length = 0;
  network.model = (preset) => (preset === 'thread-title' ? 'Moving a note' : '');
  network.agent = (request) => {
    asked.push(request);
    const last = request.messages.at(-1)!;
    return last.content === 'Move it' ? { toolCalls: question('Which deck?') } : { tokens: [`Heard: ${last.content}`] };
  };
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const answerField = () => screen.getByLabelText('Your answer');

async function openStudyAi() {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');
  await screen.findByLabelText('Message');
}

async function send(message: string) {
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
}

async function openThread(name: string) {
  await press('Study AI');
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
}

test('Study AI’s question waits in the conversation, and its answer goes on with the request and stays there', async () => {
  model();
  await openStudyAi();
  await send('Move it');
  expect(await screen.findByText('Which deck?')).toBeVisible();
  expect(asked[0].tools).toContain('ask_user');
  expect(screen.getByRole('button', { name: 'Answer' })).toBeDisabled();

  await fireEvent.changeText(answerField(), 'Biology');
  await press('Answer');

  expect(await screen.findByText(/^Heard: \[Clarification: "Which deck\?" → "Biology"\]$/)).toBeVisible();
  expect(screen.queryByLabelText('Your answer')).toBeNull();
  expect(screen.getByText('Which deck? Biology')).toBeVisible();
  expect(asked[1].messages.map((message) => message.role)).toEqual(['user', 'assistant', 'tool', 'user']);
});

test('the answer can be dictated, and goes in its own field', async () => {
  model();
  await openStudyAi();
  await send('Move it');
  await screen.findByText('Which deck?');

  await fireEvent.press(screen.getAllByRole('button', { name: 'Dictate' })[0]);
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Cell biology'));
  await press('Stop');

  await waitFor(() => expect(answerField()).toHaveDisplayValue('Cell biology'));
  expect(screen.getByLabelText('Message')).toHaveDisplayValue('');
});

test('another message can be sent in place of an answer', async () => {
  model();
  await openStudyAi();
  await send('Move it');
  await screen.findByText('Which deck?');

  await send('Never mind');

  expect(await screen.findByText('Heard: Never mind')).toBeVisible();
  expect(screen.queryByLabelText('Your answer')).toBeNull();
});

test('a question still waiting shows again when its conversation is opened again', async () => {
  model();
  await openStudyAi();
  await send('Move it');
  await screen.findByText('Which deck?');
  await press('Close');
  await press('New note');
  await screen.findByLabelText('Message');

  await openThread('Moving a note');

  expect(await screen.findByText('Which deck?')).toBeVisible();
  await fireEvent.changeText(answerField(), 'Biology');
  await press('Answer');
  expect(await screen.findByText(/^Heard: .*Biology/)).toBeVisible();
});

test('a question asked on the web can be answered on the phone, which has only what syncs', async () => {
  const webDb = openDatabase(openDriver('the-web.db'));
  const web = createStudyAgent({
    storage: databaseStorage(webDb),
    userId: () => user.id,
    ai: { complete: async () => '', stream: async () => ({ content: '', toolCalls: question('Which topic?') }) },
    api: async () => new Response(null, { status: 404 }),
  });
  const id = await web.createThread('From the web');
  await web.sendMessage('Make a deck', id);
  storePull(db, user.id, [{ ...getDocument(webDb, user.id, id)!, serverEtag: '"1"' }], { token: 'save-1' });
  model();
  await openStudyAi();

  await openThread('From the web');

  expect(await screen.findByText('Which topic?')).toBeVisible();
  await fireEvent.changeText(answerField(), 'Science');
  await press('Answer');
  expect(await screen.findByText(/^Heard: .*Science/)).toBeVisible();
});

test('an answer half-written is there again, with its question, after Study AI is closed', async () => {
  model();
  await openStudyAi();
  await send('Move it');
  await screen.findByText('Which deck?');
  await fireEvent.changeText(answerField(), 'Cell bio');
  await press('Close');

  await press('New note');

  expect(await screen.findByText('Which deck?')).toBeVisible();
  expect(answerField()).toHaveDisplayValue('Cell bio');
});

test('an answer half-written to one question is not given to the next', async () => {
  model();
  await openStudyAi();
  await send('Move it');
  await screen.findByText('Which deck?');
  await fireEvent.changeText(answerField(), 'Cell bio');
  const reply = network.agent!;
  network.agent = (request) => (request.messages.at(-1)!.content === 'Rename it' ? { toolCalls: question('To what?') } : reply(request));

  await send('Rename it');

  expect(await screen.findByText('To what?')).toBeVisible();
  expect(answerField()).toHaveDisplayValue('');
  await press('Close');
  await press('New note');
  await send('Move it');
  expect(await screen.findByText('Which deck?')).toBeVisible();
  expect(answerField()).toHaveDisplayValue('');
});

test('of two questions asked together, the second is asked once the first is answered, with no answer in its field', async () => {
  model();
  const reply = network.agent!;
  network.agent = (request) => {
    const last = request.messages.at(-1)!;
    if (last.content === 'File it') return { toolCalls: [...question('Which deck?'), ...question('Which tag?')] };
    return last.content!.includes('Biology') ? { toolCalls: question('Which tag?') } : reply(request);
  };
  await openStudyAi();
  await send('File it');
  await screen.findByText('Which deck?');
  await fireEvent.changeText(answerField(), 'Biology');

  await press('Answer');

  expect(await screen.findByText('Which tag?')).toBeVisible();
  expect(answerField()).toHaveDisplayValue('');
  await fireEvent.changeText(answerField(), 'cells');
  await press('Answer');
  expect(await screen.findByText('Which deck? Biology')).toBeVisible();
  expect(screen.getByText('Which tag? cells')).toBeVisible();
});

test('an answer half-written stays with its conversation while another is open', async () => {
  model();
  network.model = (preset, prompt) => (preset !== 'thread-title' ? '' : prompt.includes('Hello') ? 'A greeting' : 'Moving a note');
  await openStudyAi();
  await send('Hello');
  await screen.findByText('Heard: Hello');
  await press('Close');
  await press('New note');
  await send('Move it');
  await screen.findByText('Which deck?');
  await fireEvent.changeText(answerField(), 'Cell bio');

  await press('Moving a note');
  await fireEvent.press(await screen.findByRole('button', { name: /^A greeting,/ }));
  await screen.findByText('Heard: Hello');
  expect(screen.queryByLabelText('Your answer')).toBeNull();
  await press('A greeting');
  await fireEvent.press(await screen.findByRole('button', { name: /^Moving a note,/ }));

  expect(await screen.findByText('Which deck?')).toBeVisible();
  expect(answerField()).toHaveDisplayValue('Cell bio');
});

test('an answer the model fails after says so, and is not lost', async () => {
  model();
  await openStudyAi();
  await send('Move it');
  await screen.findByText('Which deck?');
  network.agent = undefined;
  await fireEvent.changeText(answerField(), 'Biology');

  await press('Answer');

  expect(await screen.findByText('Study AI couldn’t answer. Try again.')).toBeVisible();
  expect(screen.getByLabelText('Message')).toHaveDisplayValue('Biology');
});
