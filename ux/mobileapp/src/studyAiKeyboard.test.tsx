import { type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, keyboard, network, showKeyboard, type AgentReply } from './test/fakes';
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
  network.model = () => '';
  await renderRouter('./src/app', { initialUrl: '/study-ai' });
  jest.useRealTimers();
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const field = () => screen.getByLabelText('Message');

/** Types in the message field, which the phone puts its keyboard up for. */
async function type(text: string) {
  await act(async () => showKeyboard('field'));
  await fireEvent(field(), 'focus');
  await fireEvent.changeText(field(), text);
}

async function send(text: string) {
  await type(text);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  expect(keyboard.for).toBe('field');
  await press('Send');
}

/** Tells the field the keyboard has gone, as the phone does, with its last word corrected if iOS does that. */
async function fieldLeft(corrected?: string) {
  if (corrected !== undefined) await fireEvent.changeText(field(), corrected);
  await fireEvent(field(), 'blur');
}

const held = (reply: AgentReply) => {
  let release!: () => void;
  const until = new Promise<void>((resolve) => (release = resolve));
  network.agent = () => ({ ...reply, until });
  return () => act(async () => release());
};

test('Send puts the keyboard away', async () => {
  const finish = held({ tokens: ['Plants make sugar.'] });

  await send('What is photosynthesis?');

  expect(keyboard.for).toBeNull();
  await finish();
});

test('the last word iOS corrects as the keyboard goes doesn’t put the sent message back in the field', async () => {
  const finish = held({ tokens: ['Plants make sugar.'] });
  await send('What is teh');

  await fieldLeft('What is the');

  expect(field()).toHaveDisplayValue('');
  await type('And in the dark');
  expect(field()).toHaveDisplayValue('And in the dark');
  await finish();
});

test('the next message can be typed after one sent from a field that the list of conversations had replaced', async () => {
  const finish = held({ tokens: ['Plants make sugar.'] });
  await type('What is photosynthesis?');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Study AI' })).toBeEnabled());
  await press('Study AI');
  await screen.findByLabelText('Earlier conversations');
  await press('Study AI');
  await press('Send');

  await type('And in the dark');

  expect(field()).toHaveDisplayValue('And in the dark');
  await finish();
});

test('a message put back after it fails can be changed, even if the phone never said the field was left', async () => {
  network.agent = undefined;
  await send('What is photosynthesis?');
  await screen.findByText('Study AI couldn’t answer. Try again.');

  await fireEvent.changeText(field(), 'What is osmosis?');

  expect(field()).toHaveDisplayValue('What is osmosis?');
});

test('an example tapped with the keyboard up puts it away, and keeps what was being typed', async () => {
  const finish = held({ tokens: ['Drafted.'] });
  await type('The Krebs cycle');

  await press('Add the word ubiquitous');

  await waitFor(() => expect(keyboard.for).toBeNull());
  expect(field()).toHaveDisplayValue('The Krebs cycle');
  await finish();
});

test('the keyboard stays up for the next message, typed while the answer arrives and ends', async () => {
  const finish = held({ tokens: ['Plants make sugar.'] });
  await send('What is photosynthesis?');
  await fieldLeft();
  await type('And in the dark');

  await screen.findByText('Plants make sugar.');
  await finish();

  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  expect(keyboard.for).toBe('field');
});

test('a message that fails is back in its field, with the keyboard still away', async () => {
  network.agent = undefined;

  await send('What is photosynthesis?');

  expect(await screen.findByText('Study AI couldn’t answer. Try again.')).toBeVisible();
  expect(field()).toHaveDisplayValue('What is photosynthesis?');
  expect(keyboard.for).toBeNull();
});
