import { createDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { studyAiThreads } from './studyAi/threads';
import { acceptIdToken, network, setOffline, user, type AgentRequest } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

let db: Database;
const asked: AgentRequest[] = [];

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'n-osmosis', userId: user.id, contentType: 'note', title: 'Osmosis', content: 'Water crosses a membrane.', tags: [] });
  asked.length = 0;
  network.model = () => '';
  network.agent = (request) => {
    asked.push(request);
    return { tokens: [`Heard: ${request.messages.at(-1)!.content}`] };
  };
});

const ask = (text: string) => screen.getByRole('button', { name: `Ask Study AI about “${text}”` });
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

async function search(text: string) {
  await renderRouter('./src/app', { initialUrl: '/search' });
  jest.useRealTimers();
  await fireEvent.changeText(screen.getByLabelText('Search notes'), text);
}

test('a search ends with asking Study AI about it, whether or not it finds anything', async () => {
  await search('  osmosis ');

  expect(await screen.findByRole('link', { name: 'Osmosis' })).toBeVisible();
  expect(ask('osmosis')).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Search notes'), 'why is the sky blue');
  expect(await screen.findByText('Nothing matches “why is the sky blue”.')).toBeVisible();
  expect(ask('why is the sky blue')).toBeVisible();
  await press('Cards');
  expect(ask('why is the sky blue')).toBeVisible();
});

test('a search with nothing typed doesn’t offer it', async () => {
  await search(' ');

  expect(screen.queryByText(/Ask Study AI/)).toBeNull();
});

test('asking sends what was typed in a new conversation, which closes back to the search', async () => {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');
  await fireEvent.changeText(await screen.findByLabelText('Message'), 'Add the word laconic');
  await press('Send');
  await screen.findByText('Heard: Add the word laconic');
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Make it simp');
  await press('Close');
  await press('Search notes and decks');
  await fireEvent.changeText(screen.getByLabelText('Search notes'), 'osmosis');

  await fireEvent.press(ask('osmosis'));

  expect(await screen.findByText('Heard: osmosis')).toBeVisible();
  const conversation = within(screen.getByLabelText('Conversation'));
  expect(conversation.getByText('osmosis')).toBeVisible();
  expect(conversation.queryByText('Heard: Add the word laconic')).toBeNull();
  expect(asked).toHaveLength(2);
  expect(asked[1].messages).toHaveLength(1);
  expect(studyAiThreads(db, user.id)).toHaveLength(2);
  expect(screen.getByLabelText('Message')).toHaveDisplayValue('Make it simp');
  await press('Close');
  expect(screen).toHavePathname('/search');
  expect(screen.getByLabelText('Search notes')).toHaveDisplayValue('osmosis');
});

test('asks what was typed as it was typed', async () => {
  await search('what does %20 mean? 100% & a+b');

  await fireEvent.press(ask('what does %20 mean? 100% & a+b'));

  expect(await screen.findByText('Heard: what does %20 mean? 100% & a+b')).toBeVisible();
});

test('a link to Study AI asks nothing by itself', async () => {
  await renderRouter('./src/app', { initialUrl: '/study-ai?ask=osmosis&asked=osmosis' });
  jest.useRealTimers();

  expect(await screen.findByText('What do you want to ask or remember?')).toBeVisible();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Study AI' })).toBeEnabled());
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(asked).toHaveLength(0);
  expect(studyAiThreads(db, user.id)).toHaveLength(0);
});

test('offline, it is off and says that Study AI needs a connection', async () => {
  await search('osmosis');
  expect(ask('osmosis')).toBeEnabled();

  await act(async () => setOffline(true));

  const row = screen.getByRole('button', { name: 'Ask Study AI about “osmosis”. Study AI needs a connection' });
  expect(row).toBeDisabled();
  expect(within(row).getByText('Study AI needs a connection')).toBeVisible();
  await act(async () => setOffline(false));
  await waitFor(() => expect(ask('osmosis')).toBeEnabled());
});
