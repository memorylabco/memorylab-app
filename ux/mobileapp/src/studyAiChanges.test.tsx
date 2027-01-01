import { createStudyAgent, databaseStorage } from '@memorylab/agent';
import { createDocument, deleteDocument, getDocument, listedConnections, openDatabase, saveConnection, storePull, updateDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { openDriver } from './storage/nodeDriver';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { acceptIdToken, contentServer, network, speech, user, type AgentRequest } from './test/fakes';
import { syncNow } from './sync/useContentSync';
import { openReport, reportDialog, sendReport } from './test/report';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

// Storage and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

let db: Database;

afterEach(() => jest.restoreAllMocks());

const seed = (contentType: string, id: string, title: string, fields: Record<string, unknown> = {}) =>
  createDocument(db, { id, userId: user.id, contentType, title, ...(contentType === 'note' ? { content: '', tags: [], topicId: null } : {}), ...fields });
const doc = (id: string) => getDocument(db, user.id, id);

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  seed('deck', 'd-rest', 'Rest');
  seed('note', 'n-sleep', 'Sleep', { content: 'Sleep has four stages, and each night runs through them in turn.', tags: ['brain'] });
  seed('note', 'n-naps', 'Naps', { content: 'Short sleep.' });
});

type Call = [name: string, args: Record<string, unknown>];
const toolCalls = (calls: Call[]) => calls.map(([name, args], i) => ({ id: `call_${i}`, name, arguments: JSON.stringify(args) }));
const asked: AgentRequest[] = [];

/** The model proposes the changes when told to tidy, and otherwise answers "Done.". */
function model(...calls: Call[]) {
  asked.length = 0;
  network.model = (preset) => (preset === 'thread-title' ? 'Tidying up' : '');
  network.agent = (request) => {
    asked.push(request);
    const last = request.messages.at(-1)!;
    const rewritten = calls.find(([, args]) => args.content !== undefined);
    // A note's text is changed only once the whole of it has been read.
    // Over a note, the message goes with that note's text.
    const tidy = last.role === 'user' && last.content!.startsWith('Tidy up');
    if (tidy && rewritten) return { toolCalls: [{ id: 'read', name: 'get_notes_by_id', arguments: JSON.stringify({ noteId: rewritten[1].id }) }] };
    return tidy || last.toolCallId === 'read' ? { toolCalls: toolCalls(calls) } : { tokens: ['Done.'] };
  };
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const card = async (name: string) => within(await screen.findByLabelText(name));
const told = () => asked.at(-1)!.messages.filter((message) => message.role === 'tool').map((message) => message.content!);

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

const tag: Call = ['update_note', { id: 'n-naps', addTags: ['rest'] }];
const move: Call = ['move_note', { noteIds: ['n-sleep', 'n-naps'], deckId: 'd-rest' }];

test('changes show in one card before any is made, and Apply makes them all', async () => {
  model(move, tag);
  await openStudyAi();
  await send('Tidy up');
  const review = await card('2 changes to review');
  expect(review.getByText('Move 2 notes to Rest')).toBeVisible();
  expect(review.getByText('Edit Naps')).toBeVisible();
  expect(review.getByText('Add #rest')).toBeVisible();
  expect(screen.getByText('Here’s what I’ll change. Nothing happens until you apply it.')).toBeVisible();
  expect(doc('n-sleep')).toMatchObject({ topicId: null });

  await press('Apply 2 changes');

  expect(await screen.findByText('Done.')).toBeVisible();
  expect((await card('2 changes applied')).getByText('Move 2 notes to Rest')).toBeVisible();
  expect(doc('n-sleep')).toMatchObject({ topicId: 'd-rest' });
  expect(doc('n-naps')).toMatchObject({ topicId: 'd-rest', tags: ['rest'] });
});

test('it is offered every tool that changes notes but create_note, as new notes are drafts', async () => {
  model();
  await openStudyAi();
  await send('Hello');
  await screen.findByText('Done.');

  const changing = ['create_note', 'update_note', 'move_note', 'bulk_update_notes', 'archive_note', 'delete_note', 'create_topic', 'create_deck'];
  expect(asked[0].tools.filter((name) => changing.includes(name))).toEqual(changing.slice(1));
});

test('Cancel makes none, and Study AI is told', async () => {
  model(move, tag);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');

  await press('Cancel');

  expect(await screen.findByText('Done.')).toBeVisible();
  expect(await screen.findByLabelText('Changes cancelled')).toBeVisible();
  expect(told()).toEqual(['User declined.', 'User declined.']);
  expect(doc('n-sleep')).toMatchObject({ topicId: null });
});

const tick = (name: string) => screen.getByRole('checkbox', { name });
const field = (name: string) => within(screen.getByLabelText(/to review$/)).getByLabelText(name);

test('Edit gives each change a tick, and Apply makes only those left ticked', async () => {
  model(move, tag, ['archive_note', { id: 'n-sleep' }]);
  await openStudyAi();
  await send('Tidy up');
  await card('3 changes to review');
  expect(screen.queryByRole('checkbox')).toBeNull();

  await press('Edit');
  expect(tick('Move 2 notes to Rest')).toBeChecked();
  await fireEvent.press(tick('Move 2 notes to Rest'));
  await fireEvent.press(tick('Archive Sleep'));
  expect(tick('Move 2 notes to Rest')).not.toBeChecked();
  expect(tick('Edit Naps')).toBeChecked();
  await press('Apply 1 change');

  expect(await screen.findByText('Done.')).toBeVisible();
  const applied = await card('1 change applied');
  expect(applied.getByText('Edit Naps')).toBeVisible();
  expect(applied.queryByText('Archive Sleep')).toBeNull();
  expect(doc('n-sleep')).toMatchObject({ topicId: null });
  expect(doc('n-sleep')!.isArchived).not.toBe(true);
  expect(doc('n-naps')).toMatchObject({ topicId: null, tags: ['rest'] });
  expect(told()).toEqual(['User declined.', expect.stringContaining('Naps'), 'User declined.']);
});

test('with every change unticked there is nothing to apply', async () => {
  model(tag);
  await openStudyAi();
  await send('Tidy up');
  await card('1 change to review');

  await press('Edit');
  await fireEvent.press(tick('Edit Naps'));

  expect(screen.getByRole('button', { name: 'Apply 0 changes' })).toBeDisabled();
  await fireEvent.press(tick('Edit Naps'));
  expect(screen.getByRole('button', { name: 'Apply 1 change' })).toBeEnabled();
});

test('a note’s new title and text can be edited, and it is saved as the card then shows it', async () => {
  model(['update_note', { id: 'n-naps', content: 'Short sleep, under an hour.' }], ['update_note', { id: 'n-sleep', title: 'Sleep stages' }]);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');
  await press('Edit');
  expect(screen.getAllByLabelText('Title').map((each) => each.props.value)).toEqual(['Naps', 'Sleep stages']);
  expect(field('Text')).toHaveDisplayValue('Short sleep, under an hour.');

  await fireEvent.changeText(screen.getAllByLabelText('Title')[0], 'Power naps');
  await fireEvent.changeText(field('Text'), 'Short sleep, under 20 minutes.');
  await fireEvent.changeText(screen.getAllByLabelText('Title')[1], 'Stages of sleep');
  const review = await card('2 changes to review');
  expect(review.getByText(/^Rename to “Power naps” · Change its text/)).toBeVisible();
  expect(review.getByText('Rename to “Stages of sleep”')).toBeVisible();
  await press('Apply 2 changes');

  expect((await card('2 changes applied')).getByText('Rename to “Stages of sleep”')).toBeVisible();
  expect(doc('n-naps')).toMatchObject({ title: 'Power naps', content: 'Short sleep, under 20 minutes.' });
  expect(doc('n-sleep')).toMatchObject({ title: 'Stages of sleep' });
});

test('a change put back as the note is has nothing to apply', async () => {
  model(['update_note', { id: 'n-naps', content: 'Short sleep, under an hour.' }], tag);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');
  await press('Edit');

  await fireEvent.changeText(field('Text'), 'Short sleep.');

  expect((await card('2 changes to review')).getByText('Nothing to change')).toBeVisible();
  await press('Apply 1 change');
  await card('1 change applied');
  expect(doc('n-naps')).toMatchObject({ title: 'Naps', content: 'Short sleep.', tags: ['rest'] });
});

test('a change whose text alone is edited leaves the note’s title as it is', async () => {
  model(['update_note', { id: 'n-naps', content: 'Short sleep, under an hour.' }]);
  await openStudyAi();
  await send('Tidy up');
  await card('1 change to review');
  await press('Edit');

  await fireEvent.changeText(field('Text'), 'Short sleep, under 20 minutes.');

  expect((await card('1 change to review')).queryByText(/Rename/)).toBeNull();
  await press('Apply 1 change');
  await card('1 change applied');
  expect(doc('n-naps')).toMatchObject({ title: 'Naps', content: 'Short sleep, under 20 minutes.' });
});

test('edits not yet applied are there when Study AI is opened again, and gone once they are', async () => {
  model(['update_note', { id: 'n-naps', content: 'Short sleep, under an hour.' }], move);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');
  await press('Edit');
  await fireEvent.changeText(field('Text'), 'Short sleep, under 20 minutes.');
  await fireEvent.press(tick('Move 2 notes to Rest'));
  await press('Close');
  await press('New note');

  await card('2 changes to review');
  expect(field('Text')).toHaveDisplayValue('Short sleep, under 20 minutes.');
  expect(tick('Move 2 notes to Rest')).not.toBeChecked();
  await press('Apply 1 change');
  await card('1 change applied');
  expect(doc('n-naps')).toMatchObject({ content: 'Short sleep, under 20 minutes.', topicId: null });

  await press('Close');
  await press('New note');
  expect(await screen.findByText('What do you want to ask or remember?')).toBeVisible();
});

test('the card shows the words an edit changes, the text a delete removes, and every note a move reaches', async () => {
  seed('note', 'n-kept', 'Dreams', { topicId: 'd-rest' });
  model(
    ['update_note', { id: 'n-sleep', content: 'Sleep has five stages, and each night runs through them in turn.' }],
    ['delete_note', { id: 'n-naps' }],
    ['move_note', { noteIds: ['n-sleep', 'n-kept'], deckId: 'd-rest' }],
  );
  await openStudyAi();

  await send('Tidy up');

  const review = await card('3 changes to review');
  const edits = within(review.getByLabelText('Changes to its text'));
  expect(edits.getByText('four')).toBeVisible();
  expect(edits.getByLabelText(/^Sleep has Removed: four\. Added: five\. stages, and each/)).toBeVisible();
  expect(within(review.getByLabelText('Text it deletes')).getByText('Short sleep.')).toBeVisible();
  const moved = within(review.getByLabelText('Notes to move'));
  expect(moved.getByText('Sleep')).toBeVisible();
  expect(moved.getByText('Dreams already in Rest')).toBeVisible();
});

test('Undo takes back the whole turn, and says when it left a note edited since', async () => {
  model(move, tag);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');
  await press('Apply 2 changes');
  await card('2 changes applied');
  updateDocument(db, user.id, 'n-naps', { tags: ['rest', 'mine'] });

  await press('Undo');

  expect((await card('Changes undone')).getByText('1 item changed since, so Undo left that change as it is.')).toBeVisible();
  expect(doc('n-sleep')).toMatchObject({ topicId: null });
  expect(doc('n-naps')).toMatchObject({ topicId: null, tags: ['rest', 'mine'] });
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('Undo brings a deleted note back with its connections, after the server has deleted them', async () => {
  const server = (network.server = contentServer());
  const { id } = saveConnection(db, user.id, { fromNoteId: 'n-naps', toNoteId: 'n-sleep', relation: 'partOf', reason: 'A nap is light sleep.' });
  model(['delete_note', { id: 'n-naps' }]);
  await openStudyAi();
  await waitFor(() => expect(server.get(id)).toBeDefined());
  await send('Tidy up');
  await card('1 change to review');
  await press('Apply 1 change');
  await card('1 change applied');
  await waitFor(() => expect(server.get('n-naps')).toMatchObject({ _deleted: true }));
  server.save({ id, _deleted: true });
  syncNow();
  await waitFor(() => expect(doc(id)).toBeUndefined());

  await press('Undo');

  await card('Changes undone');
  expect(listedConnections(db, user.id, 'n-naps')).toEqual([expect.objectContaining({ title: 'Sleep', reason: 'A nap is light sleep.' })]);
  await waitFor(() => expect(server.get(id)).toMatchObject({ _deleted: false, reason: 'A nap is light sleep.' }));
});

test('Undo is still there when the conversation is opened again', async () => {
  model(tag);
  await openStudyAi();
  await send('Tidy up');
  await card('1 change to review');
  await press('Apply 1 change');
  await card('1 change applied');
  await press('Close');
  await press('New note');
  await screen.findByLabelText('Message');
  await press('Study AI');
  await fireEvent.press(await screen.findByRole('button', { name: /Tidying up/ }));

  await fireEvent.press((await card('1 change applied')).getByRole('button', { name: 'Undo' }));

  expect(await screen.findByLabelText('Changes undone')).toBeVisible();
  expect(doc('n-naps')).toMatchObject({ tags: [] });
});

test('changes that could not be saved say nothing was changed', async () => {
  model(move, tag);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');
  db.run(sql`create trigger full_disk before update on content when new.id = 'n-naps' begin select raise(fail, 'database or disk is full'); end`);

  await press('Apply 2 changes');

  expect((await card('Changes not applied')).getByText('Study AI couldn’t save these changes. Nothing was changed.')).toBeVisible();
  expect(doc('n-sleep')).toMatchObject({ topicId: null });
});

test('a reply that fails after the changes are made says so, and shows them made', async () => {
  model(tag);
  await openStudyAi();
  await send('Tidy up');
  await card('1 change to review');
  network.agent = undefined;

  await press('Apply 1 change');

  expect(await screen.findByText('Study AI couldn’t answer. Try again.')).toBeVisible();
  expect(await screen.findByLabelText('1 change applied')).toBeVisible();
  expect(doc('n-naps')).toMatchObject({ tags: ['rest'] });
});

/** A conversation on the web, in a database of its own, that waits on the changes given and has synced to the phone. */
async function onTheWeb(...calls: Call[]) {
  const webDb = openDatabase(openDriver(`web-${calls[0][0]}.db`));
  const everything = (from: Database) => from.select().from(content).all().map((row) => ({ ...row.document, serverEtag: '"1"' }));
  storePull(webDb, user.id, everything(db), { token: 'save-1' });
  let proposed = false;
  const web = createStudyAgent({
    storage: databaseStorage(webDb),
    userId: () => user.id,
    ai: {
      complete: async () => '',
      stream: async () => (proposed ? { content: 'Done on the web.', toolCalls: null } : ((proposed = true), { content: '', toolCalls: toolCalls(calls) })),
    },
    api: async () => new Response(null, { status: 404 }),
  });
  const id = await web.createThread('From the web');
  await web.sendMessage('Tidy up', id);
  storePull(db, user.id, [{ ...getDocument(webDb, user.id, id)!, serverEtag: '"2"' }], { token: 'save-2' });
  const applyThere = async () => {
    const review = await web.pendingQuestion(id);
    if (review?.type !== 'operation-review') throw new Error('Expected a review');
    await web.resume(id, { approvedActions: review.value.actions });
    storePull(db, user.id, everything(webDb), { token: 'save-3' });
  };
  return { applyThere };
}

async function openFromTheWeb() {
  await press('Study AI');
  await fireEvent.press(await screen.findByRole('button', { name: /From the web/ }));
}

test('a review left waiting on the web is shown, and a new note in it is made', async () => {
  await onTheWeb(['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: 'd-rest', deckTitle: null }]);
  model();
  await openStudyAi();
  await openFromTheWeb();
  const review = await card('1 change to review');
  expect(review.getByText('Create note Spindles in Rest')).toBeVisible();
  expect(within(review.getByLabelText('Text')).getByText('Bursts in N2.')).toBeVisible();

  await press('Apply 1 change');

  expect(await screen.findByLabelText('1 change applied')).toBeVisible();
  const made = db.select().from(content).all().filter((row) => row.document.title === 'Spindles');
  expect(made.map((row) => row.document.topicId)).toEqual(['d-rest']);
});

test('a new note proposed on the web can be edited before it is made', async () => {
  await onTheWeb(['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: 'd-rest', deckTitle: null }]);
  model();
  await openStudyAi();
  await openFromTheWeb();
  await card('1 change to review');
  await press('Edit');

  await fireEvent.changeText(field('Title'), 'Sleep spindles');
  await fireEvent.changeText(field('Text'), 'Bursts of 11–16 Hz in N2.');
  expect(tick('Create note Sleep spindles in Rest')).toBeChecked();
  await press('Apply 1 change');

  await card('1 change applied');
  const made = db.select().from(content).all().filter((row) => row.document.title === 'Sleep spindles');
  expect(made.map((row) => row.document)).toEqual([expect.objectContaining({ content: 'Bursts of 11–16 Hz in N2.', topicId: 'd-rest' })]);
});

test('a review answered on the web meanwhile is not applied again, and shows what became of it', async () => {
  seed('topic', 't-health', 'Health');
  const { applyThere } = await onTheWeb(['create_deck', { title: 'Dreams', topicId: 't-health' }]);
  model();
  await openStudyAi();
  await openFromTheWeb();
  await card('1 change to review');
  await applyThere();

  await press('Apply 1 change');

  expect(await screen.findByText('Done on the web.')).toBeVisible();
  expect(await screen.findByLabelText('1 change applied')).toBeVisible();
  expect(db.select().from(content).all().filter((row) => row.document.title === 'Dreams')).toHaveLength(1);
});

describe('changes to the note Study AI was opened from', () => {
  const rewrite: Call = ['update_note', { id: 'n-naps', content: 'Short sleep, under an hour.', addTags: ['rest'] }];
  const title = () => screen.getByLabelText('Title');

  async function openNaps() {
    await renderRouter('./src/app', { initialUrl: '/note/n-naps' });
    await editorPage();
    jest.useRealTimers();
  }

  async function applyOver(apply = 'Apply 1 change') {
    await press('Study AI');
    await screen.findByText(/^Reading /);
    await send('Tidy up');
    await card('1 change to review');
    await press(apply);
    await card('1 change applied');
  }

  async function closeAndSave() {
    await press('Close');
    await editorPage();
    await press('Save');
    await waitFor(() => expect(screen).not.toHavePathname('/note/n-naps'));
  }

  test('are in its form on the way back, and Save keeps them', async () => {
    model(rewrite);
    await openNaps();
    await applyOver();

    await press('Close');

    expect(await screen.findByText('#rest')).toBeVisible();
    await editorPage();
    expect(editorText()).toBe('Short sleep, under an hour.');
    await press('Save');
    await waitFor(() => expect(screen).not.toHavePathname('/note/n-naps'));
    expect(doc('n-naps')).toMatchObject({ title: 'Naps', content: 'Short sleep, under an hour.', tags: ['rest'] });
  });

  test('are saved along with what was written in it and not yet saved', async () => {
    model(tag);
    await openNaps();
    await fireEvent.changeText(title(), 'Power naps');
    await typeInEditor('Twenty minutes.');
    await applyOver();
    expect(doc('n-naps')).toMatchObject({ title: 'Naps', content: 'Short sleep.', tags: ['rest'] });

    await closeAndSave();

    expect(doc('n-naps')).toMatchObject({ title: 'Power naps', content: 'Twenty minutes.', tags: ['rest'] });
  });

  test('stay undone once Undo takes them back', async () => {
    model(rewrite);
    await openNaps();
    await applyOver();
    await press('Undo');
    await card('Changes undone');

    await closeAndSave();

    expect(doc('n-naps')).toMatchObject({ content: 'Short sleep.', tags: [] });
  });

  test('are told of when they are to text also rewritten in it, which it keeps', async () => {
    model(rewrite);
    await openNaps();
    await typeInEditor('Twenty minutes.');
    await applyOver();

    await press('Close');

    expect(await screen.findByText(/^This note was changed somewhere else while you were editing it\./)).toBeVisible();
    await editorPage();
    expect(editorText()).toBe('Twenty minutes.');
    expect(screen.getByText('#rest')).toBeVisible();
    expect(doc('n-naps')).toMatchObject({ content: 'Short sleep, under an hour.' });
  });

  test('are read with the next message', async () => {
    model(rewrite);
    await openNaps();
    await applyOver();

    await send('And now?');

    await waitFor(() => expect(asked.at(-1)!.messages.at(-1)!.content).toMatch(/^And now\?/));
    expect(asked.at(-1)!.messages.at(-1)!.content).toContain('Short sleep, under an hour.');
  });

  test('wait for the last words dictated into it, when they were proposed on the web', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await onTheWeb(tag);
    model();
    let end = () => {};
    speech.endHeld = new Promise((resolve) => (end = resolve));
    await openNaps();
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('Twenty minutes.', false));
    await press('Study AI');
    await screen.findByLabelText('Message');
    await openFromTheWeb();
    await card('1 change to review');
    await press('Apply 1 change');
    await new Promise((resolve) => setTimeout(resolve, 500));

    await act(async () => end());

    await card('1 change applied');
    await press('Close');
    await editorPage();
    await waitFor(() => expect(editorText()).toContain('Twenty minutes.'));
    expect(screen.getByText('#rest')).toBeVisible();
  });

  test('are undone only once the last words dictated into it are in, which it keeps', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    model(tag);
    await openStudyAi();
    await send('Tidy up');
    await card('1 change to review');
    await press('Apply 1 change');
    await card('1 change applied');
    await press('Close');
    let end = () => {};
    speech.endHeld = new Promise((resolve) => (end = resolve));
    await act(async () => router.push('/note/n-naps'));
    // A phone's editor takes a moment to answer.
    const bridge = (await editorPage()).ReactNativeWebView!;
    const answer = bridge.postMessage;
    bridge.postMessage = (data) => void setTimeout(() => answer(data), 50);
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('Twenty minutes.', false));
    await press('Study AI');
    await screen.findByLabelText('Message');
    await press('Study AI');
    await fireEvent.press(await screen.findByRole('button', { name: /Tidying up/ }));

    await fireEvent.press((await card('1 change applied')).getByRole('button', { name: 'Undo' }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    await act(async () => end());

    await card('Changes undone');
    await press('Close');
    await editorPage();
    await waitFor(() => expect(editorText()).toContain('Twenty minutes.'));
    expect(screen.queryByText('#rest')).toBeNull();
    expect(doc('n-naps')).toMatchObject({ content: 'Short sleep.', tags: [] });
  });
});

const reported = () => network.reports as { kind: string; answer: string; message?: string }[];

test('proposed changes are reported as proposed, without the edits made to them, and are then still there to apply', async () => {
  model(['update_note', { id: 'n-naps', title: 'Cruel naps', content: 'Cruel words.' }], move);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');
  await press('Edit');
  await fireEvent.changeText(field('Text'), 'My own words.');
  await fireEvent.press(tick('Move 2 notes to Rest'));

  await openReport('Report changes');
  expect(reportDialog().getByText(/these changes, the message that led to them and anything you write here/)).toBeVisible();
  expect(reportDialog().getByText(/can repeat some of your notes\. No other part of them is sent/)).toBeVisible();
  expect(reportDialog().getByText(/Cruel words\./)).toBeVisible();
  await sendReport();

  const [{ kind, answer, message }] = reported();
  expect({ kind, message }).toEqual({ kind: 'noteChanges', message: 'Tidy up' });
  for (const proposed of ['Edit Naps', 'Rename to “Cruel naps”', 'Cruel words.', 'Move 2 notes to Rest']) expect(answer).toContain(proposed);
  expect(answer).not.toContain('My own words');
  await press('Apply 1 change');
  await card('1 change applied');
  expect(doc('n-naps')).toMatchObject({ content: 'My own words.' });
});

test('changes are reported once applied as Study AI proposed them, not as they were edited, and can still be undone', async () => {
  model(['update_note', { id: 'n-naps', content: 'Cruel words.' }]);
  await openStudyAi();
  await send('Tidy up');
  await card('1 change to review');
  await press('Edit');
  await fireEvent.changeText(field('Text'), 'My own words.');
  await press('Apply 1 change');
  await card('1 change applied');

  await openReport('Report changes');
  await sendReport();

  const [{ kind, answer, message }] = reported();
  expect({ kind, message }).toEqual({ kind: 'noteChanges', message: 'Tidy up' });
  expect(answer).toContain('Cruel words.');
  expect(answer).not.toContain('My own words');
  await press('Undo');
  await card('Changes undone');
});

test('changes are reported after they are cancelled', async () => {
  model(['update_note', { id: 'n-naps', content: 'Cruel words.' }], tag);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');
  await press('Cancel');
  await card('Changes cancelled');

  await openReport('Report changes');
  await sendReport();

  const [{ answer }] = reported();
  expect(answer).toContain('Cruel words.');
  expect(answer).toContain('Add #rest');
});

test('a report of changes holds only the words Study AI changes in a note it writes out again, and no text it takes out', async () => {
  const long = 'My secret diary entry. '.repeat(20);
  updateDocument(db, user.id, 'n-naps', { content: `${long}Short sleep helps.` });
  updateDocument(db, user.id, 'n-sleep', { content: 'My private text.' });
  model(['update_note', { id: 'n-naps', content: `Cruel ${long}Short sleep harms.` }], ['delete_note', { id: 'n-sleep' }]);
  await openStudyAi();
  await send('Tidy up');
  await card('2 changes to review');

  await openReport('Report changes');
  await sendReport();

  const [{ answer }] = reported();
  expect(answer).toMatch(/Cruel … harms/);
  expect(answer).toContain('Delete Sleep');
  expect(answer).not.toMatch(/secret|helps|private/);
});

test.each([
  ['added to a note', { add: { where: 'end', text: 'Harmful sentence.' } }],
  ['put in the place of most of a note', { replace: [{ old: 'I sleep badly, and wake at four each night to write of it.', new: 'Harmful sentence.' }] }],
])('a report of words %s holds them and none of the note’s own, before and after they are applied', async (_, change) => {
  updateDocument(db, user.id, 'n-naps', { content: 'My address is 1 Hill Street. I sleep badly, and wake at four each night to write of it.' });
  model(['update_note', { id: 'n-naps', ...change }]);
  await openStudyAi();
  await send('Tidy up');
  await card('1 change to review');

  await openReport('Report changes');
  await sendReport();
  await press('Apply 1 change');
  await card('1 change applied');
  await openReport('Report changes');
  await sendReport();

  expect(doc('n-naps')!.content).toMatch(/^My address is 1 Hill Street\.[^]*Harmful sentence\.$/);
  const answers = reported().map(({ answer }) => answer);
  expect(answers).toHaveLength(2);
  for (const answer of answers) {
    expect(answer).toContain('Harmful sentence.');
    expect(answer).not.toMatch(/Hill Street|badly/);
  }
});

test('a move is reported as it was proposed, though one of its notes was deleted before it was applied', async () => {
  model(move);
  await openStudyAi();
  await send('Tidy up');
  await card('1 change to review');
  deleteDocument(db, user.id, 'n-naps');
  await press('Apply 1 change');
  expect((await card('1 change applied')).getByText('Move 1 note to Rest')).toBeVisible();

  await openReport('Report changes');
  await sendReport();

  expect(reported().map(({ answer }) => answer)).toEqual(['Move 2 notes to Rest']);
});
