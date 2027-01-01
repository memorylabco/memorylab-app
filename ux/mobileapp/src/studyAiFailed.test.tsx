import { createStudyAgent, databaseStorage } from '@memorylab/agent';
import { getDocument, openDatabase, storePull, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { openDriver } from './storage/nodeDriver';
import { acceptIdToken, contentServer, network, user, type AgentReply, type AgentRequest, type ContentServer } from './test/fakes';
import { killApp } from './test/killApp';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const QUESTION = 'What do you want to ask or remember?';
const FAILED = 'Study AI couldn’t answer. Try again.';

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

function model(answer: (message: string) => AgentReply = (message) => ({ tokens: [`Heard: ${message}`] })) {
  asked.length = 0;
  network.model = (preset) => (preset === 'thread-title' ? 'Words' : '');
  network.agent = (request) => {
    asked.push(request);
    return answer(request.messages.at(-1)!.content ?? '');
  };
}

const modelFails = () => {
  network.agent = undefined;
};

const askUser = (question: string): AgentReply => ({
  toolCalls: [{ id: 'ask', name: 'ask_user', arguments: JSON.stringify({ question }) }],
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const field = () => screen.getByLabelText('Message');
const conversation = () => within(screen.getByLabelText('Conversation'));
const toldByUser = () => asked.at(-1)!.messages.filter(({ role }) => role === 'user').map(({ content }) => content);

async function openStudyAi() {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');
  await screen.findByLabelText('Message');
}

async function sendField() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
}

async function send(message: string) {
  await fireEvent.changeText(field(), message);
  await sendField();
}

async function failToSend(message: string) {
  modelFails();
  await send(message);
  await screen.findByText(FAILED);
}

async function earlierConversations(title: string) {
  await waitFor(() => expect(screen.getByRole('button', { name: title })).toBeEnabled());
  await press(title);
  return within(await screen.findByLabelText('Earlier conversations'));
}

type Reply = { content: string; toolCalls: null };

/** Study AI on the web, with a database of its own, whose model answers with what `answer` gives until it `fails`. */
function theWeb(answer: () => Reply = () => ({ content: '', toolCalls: null })) {
  const webDb = openDatabase(openDriver(`web-${Math.random()}.db`));
  let stream = async () => answer();
  return {
    db: webDb,
    agent: createStudyAgent({
      storage: databaseStorage(webDb),
      userId: () => user.id,
      ai: { complete: async () => '', stream: () => stream() },
      api: async () => new Response(null, { status: 404 }),
    }),
    pull: (thread: object) => storePull(webDb, user.id, [{ ...thread, serverEtag: '"1"' } as never], { token: 'save-1' }),
    fails: () => {
      stream = () => Promise.reject(new Error('The model failed'));
    },
  };
}

test('a first message that fails adds no conversation, and sent again it starts one', async () => {
  await openStudyAi();
  await failToSend('Add the word laconic');

  expect(field()).toHaveDisplayValue('Add the word laconic');
  expect((await earlierConversations('Study AI')).getByText('No earlier conversations')).toBeVisible();
  await press('Study AI');
  model();
  await sendField();

  expect(await screen.findByText('Heard: Add the word laconic')).toBeVisible();
  expect(conversation().getAllByText('Add the word laconic')).toHaveLength(1);
  expect((await earlierConversations('Words')).getAllByRole('button', { name: /^Words, / })).toHaveLength(1);
});

test('a later message sent again after it fails is in the conversation once, with what was said before it', async () => {
  model();
  await openStudyAi();
  await send('Add the word ubiquitous');
  await screen.findByText('Heard: Add the word ubiquitous');
  await failToSend('Add the word laconic');
  model();

  await sendField();

  expect(await screen.findByText('Heard: Add the word laconic')).toBeVisible();
  expect(conversation().getAllByText('Add the word laconic')).toHaveLength(1);
  expect(conversation().getByText('Heard: Add the word ubiquitous')).toBeVisible();
  expect(toldByUser()).toEqual(['Add the word ubiquitous', 'Add the word laconic']);
});

test('a message changed before it is sent again takes the place of the one that failed, on the web too', async () => {
  model();
  await openStudyAi();
  await send('Add the word ubiquitous');
  await screen.findByText('Heard: Add the word ubiquitous');
  await failToSend('Add the word laconic');
  model();

  await send('Add the word terse');

  expect(await screen.findByText('Heard: Add the word terse')).toBeVisible();
  expect(screen.queryByText('Add the word laconic')).toBeNull();
  expect(toldByUser()).toEqual(['Add the word ubiquitous', 'Add the word terse']);

  const [{ id }] = db.select().from(content).all().filter((row) => row.contentType === 'thread');
  const web = theWeb();
  await waitFor(async () => {
    web.pull(server.get(id)!);
    expect((await web.agent.threadHistory(id)).map((message) => message.content)).toEqual([
      'Add the word ubiquitous',
      'Heard: Add the word ubiquitous',
      'Add the word terse',
      'Heard: Add the word terse',
    ]);
  });
});

test.each([
  ['Study AI is closed', async () => {
    await press('Close');
    await press('New note');
    await screen.findByLabelText('Message');
  }],
  ['the app is closed', async () => {
    await killApp(db);
    await openStudyAi();
  }],
])('a message on its way as %s is in the conversation once, when sent again', async (_, close) => {
  model();
  await openStudyAi();
  await send('Add the word ubiquitous');
  await screen.findByText('Heard: Add the word ubiquitous');
  model(() => ({ tokens: [], until: new Promise(() => {}) }));
  await send('Add the word laconic');
  await waitFor(() => expect(asked).toHaveLength(1));

  await close();
  model();
  expect(await screen.findByText('Heard: Add the word ubiquitous')).toBeVisible();
  await waitFor(() => expect(field()).toHaveDisplayValue('Add the word laconic'));
  await sendField();

  expect(await screen.findByText('Heard: Add the word laconic')).toBeVisible();
  expect(conversation().getAllByText('Add the word laconic')).toHaveLength(1);
  expect(toldByUser()).toEqual(['Add the word ubiquitous', 'Add the word laconic']);
});

test('a first message on its way as Study AI is closed adds no conversation, and is in the field on the way back', async () => {
  model(() => ({ tokens: [], until: new Promise(() => {}) }));
  await openStudyAi();
  await send('Add the word laconic');
  await waitFor(() => expect(asked).toHaveLength(1));

  await press('Close');
  await press('New note');

  expect(await screen.findByText(QUESTION)).toBeVisible();
  expect(field()).toHaveDisplayValue('Add the word laconic');
  expect((await earlierConversations('Study AI')).getByText('No earlier conversations')).toBeVisible();
});

test('a message that fails once another is begun stays in the conversation, and the field keeps the other', async () => {
  let fail!: () => void;
  const until = new Promise<void>((_, reject) => (fail = () => reject(new Error('The connection dropped'))));
  model(() => ({ tokens: [], until }));
  await openStudyAi();
  await send('Add the word laconic');
  await waitFor(() => expect(asked).toHaveLength(1));
  await fireEvent.changeText(field(), 'And terse');

  await act(async () => fail());

  expect(await screen.findByText(FAILED)).toBeVisible();
  expect(field()).toHaveDisplayValue('And terse');
  expect(conversation().getByText('Add the word laconic')).toBeVisible();
});

test('a message sent in place of an answer leaves the question waiting when it fails', async () => {
  model(() => askUser('Which deck?'));
  await openStudyAi();
  await send('Move it');
  await screen.findByText('Which deck?');

  await failToSend('Never mind');

  expect(field()).toHaveDisplayValue('Never mind');
  expect(conversation().queryByText('Never mind')).toBeNull();
  model();
  await fireEvent.changeText(screen.getByLabelText('Your answer'), 'Biology');
  await press('Answer');
  expect(await screen.findByText(/^Heard: .*Biology/)).toBeVisible();
});

describe('an answer to a question, which failed once the conversation had it', () => {
  async function failToAnswer() {
    model(() => askUser('Which deck?'));
    await openStudyAi();
    await send('Move it');
    await screen.findByText('Which deck?');
    modelFails();
    await fireEvent.changeText(screen.getByLabelText('Your answer'), 'Biology');
    await press('Answer');
    await screen.findByText(FAILED);
  }

  test.each([
    ['', async () => {}],
    [' once Study AI is opened again', async () => {
      await press('Close');
      await press('New note');
      await screen.findByText('Move it');
    }],
    [' once the app is opened again', async () => {
      await killApp(db);
      await openStudyAi();
      await screen.findByText('Move it');
    }],
    [' once its conversation is chosen again', async () => {
      await fireEvent.press((await earlierConversations('Words')).getByRole('button', { name: /^Words, / }));
      await screen.findByText('Move it');
    }],
  ])('is in the conversation once when sent again%s', async (_, before) => {
    await failToAnswer();
    await before();
    model();

    expect(field()).toHaveDisplayValue('Biology');
    await sendField();

    expect(await screen.findByText(/^Heard: .*Biology/)).toBeVisible();
    expect(conversation().getByText('Which deck? Biology')).toBeVisible();
    expect(conversation().getAllByText('Biology')).toHaveLength(1);
    expect(toldByUser()).toHaveLength(2);
  });

  test('asks nothing when sent again once another device has gone on, and shows what it did', async () => {
    await failToAnswer();
    const [thread] = db.select().from(content).all().filter((row) => row.contentType === 'thread');
    const web = theWeb(() => ({ content: 'Moved on the web.', toolCalls: null }));
    web.pull(thread.document);
    await web.agent.retry(thread.id);
    web.fails();
    await web.agent.sendMessage('And the next one?', thread.id).catch(() => {});
    storePull(db, user.id, [{ ...getDocument(web.db, user.id, thread.id)!, serverEtag: '"2"' }], { token: 'save-2' });
    model();

    await sendField();

    expect(await screen.findByText('And the next one?')).toBeVisible();
    expect(screen.getByText('Moved on the web.')).toBeVisible();
    expect(asked).toHaveLength(0);
  });
});
