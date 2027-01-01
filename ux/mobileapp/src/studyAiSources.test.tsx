import { createDocument, deleteDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { acceptIdToken, network, user, type AgentRequest } from './test/fakes';
import { act, fireEvent, renderRouter, screen } from './test/router';
import { signedIn } from './test/signedIn';

const READ = 'Study AI read the text of these for this answer. It can also use general knowledge.';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

const seed = (contentType: string, id: string, title: string, fields: Record<string, unknown> = {}) =>
  createDocument(db, { id, userId: user.id, contentType, title, content: `${title}, explained.`, tags: [], ...fields });

const pageText = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Osmosis.' }] }] };

type Call = [name: string, args: Record<string, unknown>];

/** The model makes the calls given for a message, if any, then answers. */
function model(calls: (message: string) => Call[]) {
  network.model = () => '';
  network.agent = ({ messages }: AgentRequest) => {
    const last = messages.at(-1)!;
    const wanted = last.role === 'user' ? calls(last.content!) : [];
    if (!wanted.length) return { tokens: [`Answered: ${messages.filter((message) => message.role === 'user').at(-1)!.content}`] };
    return { toolCalls: wanted.map(([name, args], i) => ({ id: `call_${messages.length}_${i}`, name, arguments: JSON.stringify(args) })) };
  };
}

async function ask(message: string) {
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText(`Answered: ${message}`);
}

async function openStudyAi() {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await screen.findByLabelText('Message');
}

test('an answer names the notes it was given, and one opens on a tap, with the conversation there on the way back', async () => {
  seed('note', 'n-osmosis', 'Osmosis');
  model(() => [['search_notes', { query: 'osmosis' }]]);
  await openStudyAi();
  await ask('What is osmosis?');
  expect(await screen.findByText(READ)).toBeVisible();

  await fireEvent.press(screen.getByRole('link', { name: 'Osmosis' }));

  expect(screen).toHavePathname('/note/n-osmosis');
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen).toHavePathname('/study-ai');
  expect(screen.getByText('Answered: What is osmosis?')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Osmosis' })).toBeVisible();
});

test('it shows the first six notes, and the rest behind their count', async () => {
  for (let n = 1; n <= 8; n++) seed('note', `n-${n}`, `Cell ${n}`);
  model(() => [['search_notes', { query: 'cell', limit: 8 }]]);
  await openStudyAi();
  await ask('What do my notes say about cells?');
  await screen.findByText(READ);
  expect(screen.getAllByRole('link')).toHaveLength(6);

  await fireEvent.press(screen.getByRole('button', { name: '2 more' }));

  expect(screen.getAllByRole('link')).toHaveLength(8);
  expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
});

test('an answer that read none says so, and whether it looked or had read some earlier', async () => {
  seed('note', 'n-osmosis', 'Osmosis');
  model((message) => (message === 'Search' ? [['search_notes', { query: 'volcano' }]] : message === 'Read' ? [['get_notes_by_id', { noteId: 'n-osmosis' }]] : []));
  await openStudyAi();

  await ask('Hello');
  expect(await screen.findByText('Study AI read none of your notes for this answer. It can use general knowledge.')).toBeVisible();
  await ask('Search');
  expect(
    await screen.findByText('Study AI looked through your notes for this answer, but read the text of none. It can also use general knowledge.'),
  ).toBeVisible();
  await ask('Read');
  await ask('And now?');
  expect(
    await screen.findByText('Study AI read nothing new for this answer. It can use what it saw earlier in this thread, and general knowledge.'),
  ).toBeVisible();
});

test('a page it read opens on a tap', async () => {
  seed('page', 'p-week', 'Week 3', { content: pageText });
  model(() => [['get_pages', { includeContent: true }]]);
  await openStudyAi();
  await ask('Summarise my page');

  await fireEvent.press(await screen.findByRole('link', { name: 'Week 3' }));

  expect(screen).toHavePathname('/page/p-week');
});

test('a note or a page deleted since shows its title and opens nothing', async () => {
  seed('note', 'n-osmosis', 'Osmosis');
  seed('page', 'p-week', 'Week 3', { content: pageText });
  model(() => [
    ['get_notes_by_id', { noteId: 'n-osmosis' }],
    ['get_pages', { includeContent: true }],
  ]);
  await openStudyAi();
  await ask('Summarise my week');
  await screen.findByText(READ);
  expect(screen.getAllByRole('link')).toHaveLength(2);

  await act(async () => {
    deleteDocument(db, user.id, 'n-osmosis');
    deleteDocument(db, user.id, 'p-week');
    contentChanged();
  });

  expect(screen.getByText('Osmosis')).toBeVisible();
  expect(screen.getByText('Week 3')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
});

test('a reply that drafts a note says what it read only if it read some', async () => {
  seed('note', 'n-osmosis', 'Osmosis');
  const draft: Call = ['draft_note', { title: 'Diffusion', content: 'Spreading out.', subject: 'biology', deckId: null, deckSubject: null, deckFits: false, flashcard: { front: 'Diffusion?', back: 'Spreading out' } }];
  model((message) => (message === 'Add diffusion' ? [['get_decks', {}], draft] : [['search_notes', { query: 'osmosis' }], draft]));
  await openStudyAi();

  await ask('Add diffusion');
  expect(await screen.findByLabelText('Draft: Diffusion')).toBeVisible();
  expect(screen.queryByText(/^Study AI (read|looked)/)).toBeNull();
  await ask('Add one that compares it with osmosis');

  expect(await screen.findByText(/^Study AI read the text of these for this answer\./)).toBeVisible();
});
