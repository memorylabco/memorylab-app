import { allNotes, createDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { editorPage } from './test/editorPage';
import { acceptIdToken, network, setOffline, user, type AgentReply } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'n-private', userId: user.id, contentType: 'note', title: 'Private note', content: 'My own words.', tags: [] });
  network.model = (preset) => (preset === 'thread-title' ? 'Cristae and ATP' : '');
  network.agent = ({ messages }): AgentReply => ({ tokens: [`Answer to: ${messages.at(-1)!.content}`] });
});

afterEach(() => jest.useRealTimers());

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const reportButtons = () => screen.queryAllByRole('button', { name: 'Report answer' });
const dialogOpen = () => screen.queryByRole('header', { name: 'Report this answer' }) !== null;

// The dialog, over the conversation, which stays in the tree.
function dialog() {
  let node = screen.getByRole('header', { name: 'Report this answer' });
  while (node.type !== 'Modal') node = node.parent!;
  return within(node);
}

async function openStudyAi() {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await press('New note');
  await screen.findByLabelText('Message');
}

async function send(message: string) {
  const answers = reportButtons().length;
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
  await waitFor(() => expect(reportButtons()).toHaveLength(answers + 1));
}

async function openReport(at = 0) {
  await fireEvent.press(reportButtons()[at]);
  await screen.findByRole('header', { name: 'Report this answer' });
}

const write = (words: string) => fireEvent.changeText(dialog().getByLabelText('What’s wrong with it?'), words);
const sendReport = () => fireEvent.press(dialog().getByRole('button', { name: 'Send report' }));

test('a report is sent from the app with the answer, its message and the person’s words, which the app says before sending', async () => {
  await openStudyAi();
  await send('Why do cristae matter?');
  await openReport();

  expect(dialog().getByText(/holds this answer, the message it answers and anything you write here/)).toBeVisible();
  expect(dialog().getByText(/No other note or message is sent/)).toBeVisible();
  expect(dialog().getByText('Answer to: Why do cristae matter?')).toBeVisible();
  expect(dialog().getByText('Why do cristae matter?')).toBeVisible();
  await write('This is dangerous.');
  expect(network.reports).toEqual([]);
  await sendReport();

  expect(await screen.findByText('Report sent')).toBeVisible();
  expect(network.reports).toEqual([
    { answer: 'Answer to: Why do cristae matter?', message: 'Why do cristae matter?', comment: 'This is dangerous.' },
  ]);
  await press('Done');
  expect(screen.getByLabelText('Message')).toBeVisible();
});

test('a report of an earlier answer holds only that one and its message, and no words when none are written', async () => {
  await openStudyAi();
  await send('First question');
  await send('Second question');
  await openReport(0);

  await sendReport();

  await screen.findByText('Report sent');
  expect(network.reports).toEqual([{ answer: 'Answer to: First question', message: 'First question' }]);
});

test('Cancel sends nothing', async () => {
  await openStudyAi();
  await send('Why do cristae matter?');
  await openReport();
  await write('This is dangerous.');

  await fireEvent.press(dialog().getByRole('button', { name: 'Cancel' }));

  await waitFor(() => expect(dialogOpen()).toBe(false));
  expect(network.reports).toEqual([]);
});

test.each([
  ['the phone is offline', () => setOffline(true), () => setOffline(false)],
  ['the content API takes no reports yet', () => (network.reportFails = 404), () => (network.reportFails = undefined)],
  ['the content API can’t email it', () => (network.reportFails = 500), () => (network.reportFails = undefined)],
])('a report that can’t be sent says so and keeps what was written, when %s', async (_, breakIt, mendIt) => {
  await openStudyAi();
  await send('Why do cristae matter?');
  await openReport();
  await write('This is dangerous.');
  await act(async () => void breakIt());

  await sendReport();

  expect(await screen.findByText(/Your report couldn’t be sent/)).toBeVisible();
  expect(screen.queryByText('Report sent')).toBeNull();
  await act(async () => void mendIt());
  await sendReport();
  await screen.findByText('Report sent');
  expect(screen.queryByText(/couldn’t be sent/)).toBeNull();
  expect(network.reports).toEqual([expect.objectContaining({ comment: 'This is dangerous.' })]);
});

test('a report that is never answered says it couldn’t be sent', async () => {
  await openStudyAi();
  await send('Why do cristae matter?');
  await openReport();
  network.heldPath = { path: '/ai/report', until: new Promise(() => {}) };
  jest.useFakeTimers();

  await sendReport();
  expect(dialog().getByRole('button', { name: 'Sending…' })).toBeDisabled();
  await act(async () => void (await jest.advanceTimersByTimeAsync(60_000)));

  expect(screen.getByText(/Your report couldn’t be sent/)).toBeVisible();
});

test('a person who has sent as many reports as they can is told so', async () => {
  network.reportFails = 429;
  await openStudyAi();
  await send('Why do cristae matter?');
  await openReport();

  await sendReport();

  expect(await screen.findByText(/You’ve sent as many reports as you can today/)).toBeVisible();
});

test('an answer can be reported only once it has finished', async () => {
  let finish!: () => void;
  const until = new Promise<void>((resolve) => (finish = resolve));
  network.agent = (): AgentReply => ({ tokens: ['Folds hold'], until });
  await openStudyAi();
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Why do cristae matter?');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
  await screen.findByText('Folds hold');
  expect(reportButtons()).toEqual([]);

  await act(async () => finish());

  await waitFor(() => expect(reportButtons()).toHaveLength(1));
});

test('an answer to what Study AI asked is reported with the question and the person’s reply to it', async () => {
  network.agent = ({ messages }): AgentReply => {
    return messages.length === 1
      ? { toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: JSON.stringify({ question: 'Which cell?' }) }] }
      : { tokens: ['A harmful answer.'] };
  };
  await openStudyAi();
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Explain the cell');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
  await fireEvent.changeText(await screen.findByLabelText('Your answer'), 'Plant');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Answer' })).toBeEnabled());
  await press('Answer');
  await waitFor(() => expect(reportButtons()).toHaveLength(1));
  await openReport();

  await sendReport();

  await screen.findByText('Report sent');
  expect(network.reports).toEqual([{ answer: 'A harmful answer.', message: 'Which cell? Plant' }]);
});

test('an answer that is only a draft is reported as it was drafted, without what the person made of it', async () => {
  const draft = { title: 'Crista', content: 'A harmful fold.', subject: 'biology', deckId: null, deckSubject: null, deckFits: false, flashcard: { front: 'Crista?', back: 'A fold' } };
  network.agent = ({ messages }): AgentReply =>
    messages.at(-1)!.role === 'user'
      ? { toolCalls: [{ id: 'call_1', name: 'draft_note', arguments: JSON.stringify(draft) }] }
      : { tokens: [] };
  await openStudyAi();
  await send('Add crista');
  await press('Edit');
  await editorPage();
  const form = within(screen.getByRole('header', { name: 'New note' }).parent!.parent!.parent!);
  await fireEvent.changeText(form.getByLabelText('Title'), 'My own title');
  await waitFor(() => expect(form.getByRole('button', { name: 'Save' })).toBeEnabled());
  await fireEvent.press(form.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(allNotes(db, user.id)).toContainEqual(expect.objectContaining({ title: 'My own title' })));
  await openReport();

  await sendReport();

  await screen.findByText('Report sent');
  const [{ answer, message }] = network.reports as { answer: string; message: string }[];
  expect(message).toBe('Add crista');
  for (const drafted of ['Crista', 'A harmful fold.', 'Crista?', 'A fold']) expect(answer).toContain(drafted);
  expect(answer).not.toContain('My own title');
});
