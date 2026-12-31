import { createDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, contentServer, network, setOffline, speech, user, type AgentReply, type AgentRequest } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

const QUESTION = 'What do you want to ask or remember?';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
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
  network.model = (preset, prompt) => (preset === 'thread-title' && prompt.includes('ubiquitous') ? 'The word ubiquitous' : '');
}

function held() {
  let release!: () => void;
  const until = new Promise<void>((resolve) => (release = resolve));
  return { until, release };
}

// expo-router's renderRouter fakes the timers, and a wait would then run out before the agent's real work is done.
async function render(url: string) {
  await renderRouter('./src/app', { initialUrl: url });
  jest.useRealTimers();
}

async function openStudyAi(from = '/') {
  await render(from);
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await screen.findByText(QUESTION);
}

async function send(message: string) {
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
}

const threads = () => db.select().from(content).all().filter((row) => row.contentType === 'thread' && row.userId === user.id);

test('+ opens Study AI, asking what to remember, with the microphone and example requests', async () => {
  await openStudyAi();

  expect(screen).toHavePathname('/study-ai');
  expect(screen.getByText(QUESTION)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Dictate' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add the word ubiquitous' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add these: ephemeral, laconic, sanguine' })).toBeVisible();
});

test('a typed message starts a thread, which syncs, and the reply streams into the conversation', async () => {
  const server = (network.server = contentServer());
  const reply = held();
  model(() => ({ tokens: ['Drafted ', 'a note on ubiquitous.'], until: reply.until }));
  await openStudyAi();

  await send('Add the word ubiquitous');

  expect(await screen.findByText('Add the word ubiquitous')).toBeVisible();
  expect(await screen.findByText('Drafted a note on ubiquitous.')).toBeVisible();
  expect(screen.queryByText(QUESTION)).toBeNull();
  await act(async () => reply.release());
  await new Promise((r) => setTimeout(r, 500));
  expect(await screen.findByRole('header', { name: 'The word ubiquitous' })).toBeVisible();
  expect(screen.getByText('Drafted a note on ubiquitous.')).toBeVisible();

  expect(threads()).toHaveLength(1);
  const [thread] = threads();
  await waitFor(() => expect(server.get(thread.id)).toMatchObject({ contentType: 'thread', name: 'The word ubiquitous' }));
});

test('a reply shows its markdown formatted: a table, a formula, a divider and a list', async () => {
  model(() => ({
    tokens: ['**Compare** \\(F = ma\\), at [a map](https://example.com):\n\n| War | Years |\n| --- | --- |\n| First | 23 |\n\n---\n\n- Rome won'],
  }));
  await openStudyAi();

  await send('Compare them');

  expect(await screen.findByRole('img', { name: 'F = ma' })).toBeVisible();
  expect(screen.getByText('Compare')).toBeVisible();
  expect(screen.getAllByRole('columnheader')).toHaveLength(2);
  expect(screen.getAllByRole('cell')).toHaveLength(2);
  expect(screen.getByRole('separator')).toBeVisible();
  expect(screen.getByText('Rome won')).toBeVisible();
  expect(screen.queryByText(/\*\*|---|\||\\|example\.com/)).toBeNull();
});

test('a formula or a table’s row being written shows once it is whole', async () => {
  const reply = held();
  model(() => ({ tokens: ['It cost $5. Compare $x = \\frac{1}'], until: reply.until }));
  await openStudyAi();

  await send('Compare them');

  expect(await screen.findByText(/^It cost \$5\. Compare\s*$/)).toBeVisible();
  await act(async () => reply.release());
});

const call = (name: string, args: Record<string, unknown>) => [{ id: 'call_1', name, arguments: JSON.stringify(args) }];

test('it asks under the phone-agent preset, offering the tools that read notes, draft_note, start_quiz, and those that change notes but create_note', async () => {
  model(() => ({ tokens: ['Plants make sugar from light.'] }));
  await openStudyAi();

  await send('What is photosynthesis?');

  expect(await screen.findByText('Plants make sugar from light.')).toBeVisible();
  expect(asked).toEqual([
    expect.objectContaining({
      preset: 'phone-agent',
      tools: [
        'search_notes',
        'get_topics',
        'get_decks',
        'get_pages',
        'get_notes_by_topic',
        'get_notes_by_deck',
        'get_notes_by_id',
        'get_tags',
        'find_related_notes',
        'ask_user',
        'draft_note',
        'start_quiz',
        'update_note',
        'move_note',
        'bulk_update_notes',
        'archive_note',
        'delete_note',
        'create_topic',
        'create_deck',
      ],
      messages: [expect.objectContaining({ role: 'user', content: 'What is photosynthesis?' })],
    }),
  ]);
});

test('while it works, it says what it has done and is doing', async () => {
  createDocument(db, { id: 'n-osmosis', userId: user.id, contentType: 'note', title: 'Osmosis', content: 'Water crosses a membrane.', tags: [] });
  const answer = held();
  network.agent = ({ messages }) => {
    const last = messages.at(-1)!;
    if (last.role !== 'tool') return { toolCalls: call('search_notes', { query: 'osmosis' }) };
    return { tokens: [], until: answer.until };
  };
  await openStudyAi();

  await send('What do my notes say about osmosis?');

  expect(await screen.findByText('Searched your notes')).toBeVisible();
  expect(screen.getByText('Thinking…')).toBeVisible();
  await act(async () => answer.release());
});

test('a question is answered from the notes on the phone, and the steps to it go', async () => {
  createDocument(db, { id: 'n-osmosis', userId: user.id, contentType: 'note', title: 'Osmosis', content: 'Water crosses a membrane.', tags: [] });
  network.agent = ({ messages }) => {
    const last = messages.at(-1)!;
    if (last.role !== 'tool') return { toolCalls: call('search_notes', { query: 'osmosis' }) };
    return { tokens: [last.content!.includes('Water crosses a membrane.') ? 'Your note says water crosses a membrane.' : 'Nothing.'] };
  };
  await openStudyAi();

  await send('What do my notes say about osmosis?');

  expect(await screen.findByText('Your note says water crosses a membrane.')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('Searched your notes')).toBeNull());
});

test('asked which notes relate to one, it finds them by meaning and says so while it does', async () => {
  createDocument(db, { id: 'n-osmosis', userId: user.id, contentType: 'note', title: 'Osmosis', content: 'Water crosses a membrane.', tags: [] });
  createDocument(db, { id: 'n-diffusion', userId: user.id, contentType: 'note', title: 'Diffusion', content: 'Particles spread out.', tags: [] });
  network.nearest = () => ['n-diffusion'];
  const search = held();
  network.heldPath = { path: '/notes/related', until: search.until };
  network.agent = ({ messages }) => {
    const last = messages.at(-1)!;
    if (last.role !== 'tool') return { toolCalls: call('find_related_notes', { anchorIds: ['n-osmosis'] }) };
    return { tokens: [last.content!.includes('Diffusion') ? 'Diffusion is close in meaning.' : 'None.'] };
  };
  await openStudyAi();

  await send('Which notes relate to Osmosis?');

  expect(await screen.findByText('Finding related notes…')).toBeVisible();
  await act(async () => search.release());
  expect(await screen.findByText('Diffusion is close in meaning.')).toBeVisible();
});

test('the welcome says it answers questions as well as drafts notes, and gives an example of each', async () => {
  createDocument(db, { id: 'n-osmosis', userId: user.id, contentType: 'note', title: 'Osmosis', content: 'Water crosses a membrane.', tags: [] });
  model((message) => ({ tokens: [`Heard: ${message}`] }));

  await openStudyAi();

  expect(screen.getByText(/Ask about your notes, or anything you’re studying\./)).toBeVisible();
  expect(screen.getByText(/nothing is added to your notes until you save it/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add the word ubiquitous' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'How do vaccines train the immune system?' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'What do my notes say about Osmosis?' }));
  expect(await screen.findByText('Heard: What do my notes say about Osmosis?')).toBeVisible();
});

test('a later message continues the same thread', async () => {
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await openStudyAi();

  await send('Add the word ubiquitous');
  expect(await screen.findByText('Heard: Add the word ubiquitous')).toBeVisible();
  await send('Make it simpler');

  expect(await screen.findByText('Heard: Make it simpler')).toBeVisible();
  expect(screen.getByText('Heard: Add the word ubiquitous')).toBeVisible();
  expect(threads()).toHaveLength(1);
  expect(asked.at(-1)!.messages.filter((message) => message.role === 'user').map((message) => message.content)).toEqual([
    'Add the word ubiquitous',
    'Make it simpler',
  ]);
});

test('a spoken message is sent as heard', async () => {
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await openStudyAi();

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Add the word laconic'));
  await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

  expect(await screen.findByText('Heard: Add the word laconic')).toBeVisible();
});

test('an example request is sent when tapped', async () => {
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await openStudyAi();

  await fireEvent.press(screen.getByRole('button', { name: 'Add these: ephemeral, laconic, sanguine' }));

  expect(await screen.findByText('Heard: Add these: ephemeral, laconic, sanguine')).toBeVisible();
});

const field = () => screen.getByLabelText('Message').props.value as string;

test('a sent message leaves the field for the next one while its reply streams', async () => {
  const reply = held();
  model((message) => ({ tokens: [`Heard: ${message}`], until: message.includes('ubiquitous') ? reply.until : undefined }));
  await openStudyAi();

  await send('Add the word ubiquitous');
  expect(await screen.findByText('Heard: Add the word ubiquitous')).toBeVisible();
  expect(field()).toBe('');
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Add the word laconic'));
  await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
  await act(async () => reply.release());

  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  expect(field()).toBe('Add the word laconic');
});

test('an example tapped leaves what the user was writing in the field', async () => {
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await openStudyAi();

  await fireEvent.changeText(screen.getByLabelText('Message'), 'The Krebs cycle, in three steps');
  await fireEvent.press(screen.getByRole('button', { name: 'Add the word ubiquitous' }));

  expect(await screen.findByText('Heard: Add the word ubiquitous')).toBeVisible();
  expect(field()).toBe('The Krebs cycle, in three steps');
});

test('a reply that fails says so, and its message is back in the field to send again', async () => {
  await openStudyAi();

  await send('Add the word ubiquitous');

  expect(await screen.findByText('Study AI couldn’t answer. Try again.')).toBeVisible();
  expect(field()).toBe('Add the word ubiquitous');
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('Heard: Add the word ubiquitous')).toBeVisible();
});

test('a reply that fails says so beside the message field, where the conversation can’t scroll it out of sight', async () => {
  await openStudyAi();

  await send('Add the word ubiquitous');

  let around = (await screen.findByText('Study AI couldn’t answer. Try again.')).parent;
  while (around) {
    if (around.type === 'RCTScrollView') expect(within(around).queryByLabelText('Conversation')).toBeNull();
    around = around.parent;
  }
});

test('a thread that can’t be saved says Study AI couldn’t answer, and keeps the message to send again', async () => {
  model((message) => ({ tokens: [`Heard: ${message}`] }));
  await openStudyAi();
  db.run(sql`create trigger full_disk before insert on content begin select raise(fail, 'database or disk is full'); end`);

  await send('Add the word ubiquitous');

  expect(await screen.findByText('Study AI couldn’t answer. Try again.')).toBeVisible();
  expect(field()).toBe('Add the word ubiquitous');
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('Heard: Add the word ubiquitous')).toBeVisible();
});

test('Write it myself opens the note form, which closes back to the tab', async () => {
  await openStudyAi('/decks');

  await fireEvent.press(screen.getByRole('button', { name: 'Write it myself' }));

  expect(screen).toHavePathname('/capture');
  expect(screen.getByRole('header', { name: 'New note' })).toBeVisible();
  expect(screen.queryByText(/^Offline\./)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen).toHavePathname('/decks');
});

test('+ pressed before the phone has said whether it is online waits for it, and opens the note form when offline', async () => {
  const state = held();
  network.stateHeld = state.until;
  network.offline = true;
  await render('/');

  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await act(async () => state.release());

  await waitFor(() => expect(screen).toHavePathname('/capture'));
  expect(await screen.findByText(/^Offline\./)).toBeVisible();
});

test('+ pressed twice while the phone says whether it is online opens one screen, which closes back to the tab', async () => {
  const state = held();
  network.stateHeld = state.until;
  network.offline = true;
  await render('/decks');

  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await act(async () => state.release());
  await waitFor(() => expect(screen).toHavePathname('/capture'));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  expect(screen).toHavePathname('/decks');
});

test('offline, + opens the note form, saying AI suggestions are off', async () => {
  setOffline(true);
  await render('/');
  await act(async () => {});

  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));

  expect(screen).toHavePathname('/capture');
  expect(screen.getByRole('header', { name: 'New note' })).toBeVisible();
  expect(await screen.findByText(/^Offline\./)).toBeVisible();
});
