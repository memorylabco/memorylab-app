import { allNotes, createDocument, deleteDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { contentWritten } from './storage/useContent';
import { editorPage } from './test/editorPage';
import { acceptIdToken, network, setOffline, user, type AgentReply } from './test/fakes';
import { openReport as openReportOf, pressInReport, reportDialog as dialog, reportOpen, sendReport, writeInReport as write } from './test/report';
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

const openReport = (at?: number) => openReportOf('Report answer', at);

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
  await pressInReport('Send report');

  expect(await screen.findByText('Report sent')).toBeVisible();
  expect(network.reports).toEqual([
    { kind: 'answer', answer: 'Answer to: Why do cristae matter?', message: 'Why do cristae matter?', comment: 'This is dangerous.' },
  ]);
  await press('Done');
  expect(screen.getByLabelText('Message')).toBeVisible();
});

test('a report of an earlier answer holds only that one and its message, and no words when none are written', async () => {
  await openStudyAi();
  await send('First question');
  await send('Second question');
  await openReport(0);

  await pressInReport('Send report');

  await screen.findByText('Report sent');
  expect(network.reports).toEqual([{ kind: 'answer', answer: 'Answer to: First question', message: 'First question' }]);
});

test('Cancel sends nothing', async () => {
  await openStudyAi();
  await send('Why do cristae matter?');
  await openReport();
  await write('This is dangerous.');

  await pressInReport('Cancel');

  await waitFor(() => expect(reportOpen()).toBe(false));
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

  await pressInReport('Send report');

  expect(await screen.findByText(/Your report couldn’t be sent/)).toBeVisible();
  expect(screen.queryByText('Report sent')).toBeNull();
  await act(async () => void mendIt());
  await pressInReport('Send report');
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

  await pressInReport('Send report');
  expect(dialog().getByRole('button', { name: 'Sending…' })).toBeDisabled();
  await act(async () => void (await jest.advanceTimersByTimeAsync(60_000)));

  expect(screen.getByText(/Your report couldn’t be sent/)).toBeVisible();
});

test('a person who has sent as many reports as they can is told so', async () => {
  network.reportFails = 429;
  await openStudyAi();
  await send('Why do cristae matter?');
  await openReport();

  await pressInReport('Send report');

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

  await pressInReport('Send report');

  await screen.findByText('Report sent');
  expect(network.reports).toEqual([{ kind: 'answer', answer: 'A harmful answer.', message: 'Which cell? Plant' }]);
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

  await pressInReport('Send report');

  await screen.findByText('Report sent');
  const [{ answer, message }] = network.reports as { answer: string; message: string }[];
  expect(message).toBe('Add crista');
  for (const drafted of ['Crista', 'A harmful fold.', 'Crista?', 'A fold']) expect(answer).toContain(drafted);
  expect(answer).not.toContain('My own title');
});

test('a question Study AI asks is reported before it is answered, with the message that led to it, and keeps the answer half-written', async () => {
  network.agent = ({ messages }): AgentReply =>
    messages.length === 1
      ? { toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: JSON.stringify({ question: 'Which harmful cell?' }) }] }
      : { tokens: [`Answer to: ${messages.at(-1)!.content}`] };
  await openStudyAi();
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Explain the cell');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
  await fireEvent.changeText(await screen.findByLabelText('Your answer'), 'The plant ce');
  await openReportOf('Report question');

  expect(dialog().getByText(/holds this question, the message that led to it and anything you write here/)).toBeVisible();
  expect(dialog().getByText('Which harmful cell?')).toBeVisible();
  expect(dialog().getByText('Explain the cell')).toBeVisible();
  expect(dialog().queryByText(/The plant ce/)).toBeNull();
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'question', answer: 'Which harmful cell?', message: 'Explain the cell' }]);
  expect(screen.getByLabelText('Your answer').props.value).toBe('The plant ce');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Answer' })).toBeEnabled());
  await press('Answer');
  expect(await screen.findByText(/^Answer to: .*The plant ce/)).toBeVisible();
});

const thread = (id: string, name: string) => createDocument(db, { id, userId: user.id, contentType: 'thread', name });

async function openList(title: string) {
  await waitFor(() => expect(screen.getByRole('button', { name: title })).toBeEnabled());
  await press(title);
  return within(await screen.findByLabelText('Earlier conversations'));
}

const nameReports = () => screen.queryAllByRole('button', { name: /^Report this name/ });

async function openThread(name: RegExp, title: string) {
  await fireEvent.press(within(screen.getByLabelText('Earlier conversations')).getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByLabelText('Earlier conversations')).toBeNull());
  await openList(title);
}

test('the name Study AI gave the open conversation is reported from under the list of them, without what was said in it', async () => {
  thread('t-older', 'A harmful name');
  await openStudyAi();
  await send('Why do cristae matter?');
  await openList('Cristae and ATP');
  expect(nameReports()).toHaveLength(1);

  await openReportOf('Report this name: Cristae and ATP');
  expect(dialog().getByText(/holds this name and anything you write here/)).toBeVisible();
  expect(dialog().getByText('Cristae and ATP')).toBeVisible();
  await sendReport();
  await openThread(/^A harmful name, /, 'A harmful name');
  expect(nameReports()).toHaveLength(1);
  await openReportOf('Report this name: A harmful name');
  await write('This is cruel.');
  await sendReport();

  expect(network.reports).toEqual([
    { kind: 'conversationName', answer: 'Cristae and ATP' },
    { kind: 'conversationName', answer: 'A harmful name', comment: 'This is cruel.' },
  ]);
  expect(screen.getByLabelText('Earlier conversations')).toBeVisible();
});

test('there is no name to report until a conversation Study AI has named is open', async () => {
  thread('t-named', 'Folds');
  thread('t-new', 'New thread');
  thread('t-new-v1', 'New Thread');
  thread('t-blank', ' ');
  await openStudyAi();
  await openList('Study AI');
  expect(nameReports()).toEqual([]);

  for (const [name, title] of [[/^New thread, /, 'Study AI'], [/^New Thread, /, 'New Thread'], [/^Untitled conversation, /, ' ']] as const) {
    await openThread(name, title);
    expect(nameReports()).toEqual([]);
  }
  await openThread(/^Folds, /, 'Folds');

  expect(nameReports()).toHaveLength(1);
});

test('a report of a conversation’s name stays open when a sync takes the conversation away', async () => {
  thread('t-older', 'A harmful name');
  await openStudyAi();
  await openList('Study AI');
  await openThread(/^A harmful name, /, 'A harmful name');
  await openReportOf('Report this name: A harmful name');
  await write('This is cruel.');

  await act(async () => {
    deleteDocument(db, user.id, 't-older');
    contentWritten();
  });
  expect(screen.getByText('No earlier conversations')).toBeVisible();
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'conversationName', answer: 'A harmful name', comment: 'This is cruel.' }]);
});
