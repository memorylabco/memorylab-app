import { createDocument, getDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, setOffline, speech, user, type AgentRequest } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

let db: Database;

const note = (id: string, title: string, text: string, topicId: string | null = null) =>
  createDocument(db, { id, userId: user.id, contentType: 'note', title, content: text, tags: [], topicId });

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'd-bio', userId: user.id, contentType: 'deck', title: 'Biology' });
  note('n-membrane', 'Cell membranes', 'Two layers of fat.');
  note('n-diffusion', 'Diffusion', 'Particles spread out.');
  note('n-osmosis', 'Osmosis', 'Water crosses [[n-membrane|a membrane]], a kind of [[n-diffusion|diffusion]]. See [[Tonicity]].', 'd-bio');
});

const asked: AgentRequest[] = [];

function model(reply = 'Water moves.') {
  asked.length = 0;
  network.model = () => '';
  network.agent = (request) => {
    asked.push(request);
    return { tokens: [reply] };
  };
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const said = () => asked.at(-1)!.messages.at(-1)!.content!;

async function send(message: string) {
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await press('Send');
}

async function openNote() {
  await renderRouter('./src/app', { initialUrl: '/deck/d-bio' });
  await fireEvent.press(screen.getByRole('link', { name: 'Osmosis' }));
  await editorPage();
  jest.useRealTimers();
}

test('Study AI opened from a note says what it reads, explains the note, and closes back to it', async () => {
  model();
  await openNote();

  await press('Study AI');

  expect(screen).toHavePathname('/study-ai');
  expect(await screen.findByText('Reading Osmosis and 2 linked notes')).toBeVisible();
  await press('Explain this note');
  expect(await screen.findByText('Water moves.')).toBeVisible();
  expect(said()).toMatch(/^Explain this note\n/);
  expect(said()).toContain('Water crosses');
  expect(said()).toContain('Two layers of fat.');
  expect(said()).toContain('Particles spread out.');
  expect(screen.getByRole('link', { name: 'Cell membranes' })).toBeVisible();
  await press('Close');
  expect(screen).toHavePathname('/note/n-osmosis');
});

test('it reads the note with the changes not yet saved, which are still there on the way back', async () => {
  model();
  await openNote();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Osmosis in cells');
  await typeInEditor('Water crosses a membrane towards salt.');

  await press('Study AI');
  expect(await screen.findByText('Reading Osmosis in cells')).toBeVisible();
  await send('Explain this');

  expect(await screen.findByText('Water moves.')).toBeVisible();
  expect(said()).toContain('Osmosis in cells');
  expect(said()).toContain('Water crosses a membrane towards salt.');
  await press('Close');
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Osmosis in cells');
  expect(editorText()).toBe('Water crosses a membrane towards salt.');
  expect(getDocument(db, user.id, 'n-osmosis')).toMatchObject({ title: 'Osmosis' });
});

test('words being dictated into the note are kept in it as Study AI opens', async () => {
  model();
  await openNote();
  await press('Dictate');
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Salt draws it.'));

  await press('Study AI');
  await send('Explain this');

  expect(await screen.findByText('Water moves.')).toBeVisible();
  expect(speech.listening).toBe(false);
  expect(said()).toContain('Salt draws it.');
});

test('Study AI opened from a deck knows which deck a question is about, and offers one', async () => {
  model();
  await renderRouter('./src/app', { initialUrl: '/deck/d-bio' });
  jest.useRealTimers();

  await press('Study AI');

  expect(await screen.findByText('Reading Biology')).toBeVisible();
  await press('What are the main ideas in this deck?');
  expect(await screen.findByText('Water moves.')).toBeVisible();
  expect(said()).toContain('[Biology] (deck, id: d-bio)');
  await press('Close');
  expect(screen).toHavePathname('/deck/d-bio');
});

test('Study AI opened from a page explains the page, as on the web', async () => {
  createDocument(db, {
    id: 'p-week',
    userId: user.id,
    contentType: 'page',
    title: 'Week 3',
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cells take in water.' }] }] },
  });
  model();
  await renderRouter('./src/app', { initialUrl: '/page/p-week' });
  jest.useRealTimers();

  await press('Study AI');

  expect(await screen.findByText('Reading Week 3')).toBeVisible();
  await press('Explain this page');
  expect(await screen.findByText('Water moves.')).toBeVisible();
  expect(said()).toContain('Cells take in water.');
  await press('Close');
  expect(screen).toHavePathname('/page/p-week');
});

test('the note it was opened from, among those an answer read, goes back to it', async () => {
  model();
  await openNote();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Osmosis in cells');
  await press('Study AI');
  await send('Explain this');
  await screen.findByText('Water moves.');

  await fireEvent.press(screen.getByRole('link', { name: 'Osmosis' }));

  expect(screen).toHavePathname('/note/n-osmosis');
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Osmosis in cells');
  await press('Close');
  expect(screen.getByRole('header', { name: 'Discard your changes?' })).toBeVisible();
});

test('opened from +, it reads no screen', async () => {
  model();
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');

  await send('Explain this');

  expect(await screen.findByText('Water moves.')).toBeVisible();
  expect(said()).toBe('Explain this');
  expect(screen.queryByText(/^Reading /)).toBeNull();
});

test('what is typed over a note stays out of the conversation + opens', async () => {
  model();
  await openNote();
  await press('Study AI');
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Why does salt');
  await press('Close');
  await press('Close');
  await fireEvent.press(screen.getByRole('button', { name: 'Back to decks' }));

  await press('New note');

  expect((await screen.findByLabelText('Message')).props.value).toBe('');
});

test('offline, the button on a note and on a deck says Study AI needs a connection', async () => {
  setOffline(true);
  await renderRouter('./src/app', { initialUrl: '/deck/d-bio' });
  await act(async () => {});

  expect(await screen.findByRole('button', { name: 'Study AI needs a connection' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('link', { name: 'Osmosis' }));
  await editorPage();
  jest.useRealTimers();
  expect(await screen.findByRole('button', { name: 'Study AI needs a connection' })).toBeDisabled();
});
