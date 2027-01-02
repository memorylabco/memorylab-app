import { allNotes, changeAiMode, createDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { acceptIdToken, clipboard, network, user, type AgentReply } from './test/fakes';
import { killApp } from './test/killApp';
import { reachesThePhone } from './test/onThePhone';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const ANSWER = 'More **folds** hold more chains, \\(x^2\\). See [Wikipedia](https://en.wikipedia.org/wiki/Crista).';
const TEXT = 'More **folds** hold more chains, \\(x^2\\). See Wikipedia.';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  network.model = (preset) => (preset === 'thread-title' ? 'Cristae and ATP' : '');
  network.agent = (): AgentReply => ({ tokens: [ANSWER] });
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const notes = () => allNotes(db, user.id);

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

async function ask() {
  await openStudyAi();
  await send('Why do cristae matter?');
  await screen.findByRole('button', { name: 'Cristae and ATP' });
  await screen.findByRole('button', { name: 'Copy answer' });
}

// The note form, over the conversation, which stays in the tree.
function form() {
  let node = screen.getByRole('header', { name: 'New note' });
  while (node.type !== 'Modal') node = node.parent!;
  return within(node);
}
const formOpen = () => screen.queryByRole('header', { name: 'New note' }) !== null;

async function openForm() {
  await press('Save as note');
  await editorPage();
}

async function save() {
  await waitFor(() => expect(form().getByRole('button', { name: 'Save' })).toBeEnabled());
  await fireEvent.press(form().getByRole('button', { name: 'Save' }));
}

test('an answer is copied as it is shown, without web addresses, and the button says so', async () => {
  await ask();

  await press('Copy answer');

  expect(await screen.findByText('Copied')).toBeVisible();
  expect(clipboard.text).toBe(TEXT);
});

test('a web address the model wrote is neither shown nor copied, except in code', async () => {
  network.agent = (): AgentReply => ({ tokens: ['Read https://example.com/cristae\n\n```\ncurl https://example.com\n```'] });
  await ask();

  expect(screen.queryByText(/example\.com\/cristae/)).toBeNull();
  expect(screen.getByText(/curl https:\/\/example\.com/)).toBeVisible();
  await press('Copy answer');
  await screen.findByText('Copied');
  expect(clipboard.text).toBe('Read \n\n```\ncurl https://example.com\n```');
});

test('an answer that opens with code is copied and made a note of as code', async () => {
  network.agent = (): AgentReply => ({ tokens: ['    # literal\n\nThat is a comment.'] });
  await ask();

  await press('Copy answer');
  await screen.findByText('Copied');
  expect(clipboard.text).toBe('    # literal\n\nThat is a comment.');
  await openForm();
  await save();

  await screen.findByText('Saved as a note');
  expect(notes()[0].content).toMatch(/^( {4}|```\n)# literal/);
});

test('an answer of a web address alone, which isn’t shown, can’t be copied or made a note of', async () => {
  network.agent = (): AgentReply => ({ tokens: ['https://example.com/cristae'] });
  await openStudyAi();
  await send('Why do cristae matter?');

  await screen.findByText(/read none of your notes/);
  expect(screen.queryByRole('button', { name: 'Copy answer' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save as note' })).toBeNull();
});

test('an answer that can’t be copied says so', async () => {
  clipboard.fails = true;
  await ask();

  await press('Copy answer');

  expect(await screen.findByText('Couldn’t copy')).toBeVisible();
});

test('Save as note opens the note form with the answer, titled after the conversation, and saves only on Save', async () => {
  await ask();

  await openForm();

  expect(form().getByLabelText('Title')).toHaveDisplayValue('Cristae and ATP');
  expect(editorText()).toContain('More folds hold more chains');
  expect(form().getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  expect(notes()).toEqual([]);

  await fireEvent.changeText(form().getByLabelText('Title'), 'Why cristae fold');
  await save();

  expect(await screen.findByText('Saved as a note')).toBeVisible();
  expect(formOpen()).toBe(false);
  expect(notes()).toEqual([expect.objectContaining({ title: 'Why cristae fold', content: expect.stringContaining('More **folds** hold more chains, $x^2$. See Wikipedia.'), topicId: null, captureMethod: 'studyAi' })]);
  expect(notes()[0]).not.toHaveProperty('flashcard.front');
  expect(screen.queryByRole('button', { name: 'Save as note' })).toBeNull();
});

test('a flashcard the person adds to an answer’s note isn’t kept as one Study AI wrote', async () => {
  await ask();
  await openForm();
  await fireEvent.press(form().getByRole('button', { name: 'Add flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why do cristae fold?');
  await fireEvent.changeText(screen.getByLabelText('Back'), 'For more chains');
  await press('Add card');
  await save();

  await screen.findByText('Saved as a note');
  expect(notes()[0]).toMatchObject({ captureMethod: 'studyAi', flashcard: { back: 'For more chains' } });
  expect(notes()[0]).not.toHaveProperty('studyAiCard');
});

test('“Saved as a note” and Undo share a full-width row with no other buttons', async () => {
  await ask();
  await openForm();
  await save();

  const row = (await screen.findByText('Saved as a note')).parent!;
  expect(within(row).getAllByRole('button').map((button) => button.props.accessibilityLabel)).toEqual(['Undo']);
  expect(row).toHaveStyle({ width: '100%' });
});

test('closing the form with nothing changed asks nothing and saves nothing', async () => {
  await ask();
  await openForm();

  await fireEvent.press(form().getByRole('button', { name: 'Close' }));

  await waitFor(() => expect(formOpen()).toBe(false));
  expect(notes()).toEqual([]);
  expect(screen.getByRole('button', { name: 'Save as note' })).toBeVisible();
});

test('Undo takes the note back, also once Study AI is opened again, and it can be saved again', async () => {
  await ask();
  await openForm();
  await save();
  await screen.findByText('Saved as a note');
  await press('Close');
  await press('New note');
  await screen.findByLabelText('Message');
  await press('Study AI');
  await fireEvent.press(await screen.findByRole('button', { name: /Cristae and ATP/ }));
  expect(await screen.findByText('Saved as a note')).toBeVisible();

  await press('Undo');

  expect(await screen.findByRole('button', { name: 'Save as note' })).toBeVisible();
  expect(notes()).toEqual([]);
});

test('Undo leaves a note edited since, and says so', async () => {
  await ask();
  await openForm();
  await save();
  await screen.findByText('Saved as a note');
  updateDocument(db, user.id, notes()[0].id, { title: 'Mine now' });

  await press('Undo');

  expect(await screen.findByText('Saved as a note. You’ve changed it since, so Undo left it as it is.')).toBeVisible();
  expect(notes()).toEqual([expect.objectContaining({ title: 'Mine now' })]);
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('a note that can’t be saved says so in the form, which keeps what was written', async () => {
  await ask();
  await openForm();
  await fireEvent.changeText(form().getByLabelText('Title'), 'Why cristae fold');
  db.run(sql`create trigger full_disk before insert on content begin select raise(fail, 'database or disk is full'); end`);

  await save();

  expect(await screen.findByText('Memory Lab couldn’t save this note. Try again.')).toBeVisible();
  expect(form().getByLabelText('Title')).toHaveDisplayValue('Why cristae fold');
});

test('a save that can’t forget what was kept of the form saves nothing, and the next one saves one note', async () => {
  await ask();
  await openForm();
  await fireEvent.changeText(form().getByLabelText('Title'), 'Why cristae fold');
  await reachesThePhone(db, 'Why cristae fold');
  db.run(sql`create trigger full_disk before delete on kept_writing begin select raise(fail, 'database or disk is full'); end`);
  await save();
  expect(await screen.findByText('Memory Lab couldn’t save this note. Try again.')).toBeVisible();
  expect(notes()).toEqual([]);
  db.run(sql`drop trigger full_disk`);

  await save();

  await screen.findByText('Saved as a note');
  expect(notes()).toHaveLength(1);
});

describe('a note saved before its deck and tags are suggested, under Autopilot', () => {
  let release: () => void;

  beforeEach(() => {
    changeAiMode(db, user.id, 'autopilot');
    createDocument(db, { id: 'n-tagged', userId: user.id, contentType: 'note', title: 'Tagged', content: '', tags: ['membranes'] });
    network.suggest = () => ({ flashcard: null, cloze: null, deckId: 'd-cell', tags: ['membranes'], newTags: [] });
  });

  const made = () => notes().find((note) => note.id !== 'n-tagged');

  async function saveAtOnce() {
    await ask();
    network.heldPath = { path: '/ai/completion', until: new Promise((resolve) => (release = resolve)) };
    await openForm();
    await save();
    await screen.findByText('Saved as a note');
    expect(made()).toMatchObject({ topicId: null, tags: [] });
  }

  const filed = async () => {
    await act(async () => release());
    await waitFor(() => expect(made()).toMatchObject({ topicId: 'd-cell', tags: ['membranes'] }));
  };

  test('is filed once they come, and Undo still takes it back', async () => {
    await saveAtOnce();
    await filed();

    await press('Undo');

    expect(await screen.findByRole('button', { name: 'Save as note' })).toBeVisible();
    expect(made()).toBeUndefined();
  });

  test.each([
    ['another title', { title: 'Cristae and ATP output' }, { title: 'Cristae and ATP output', topicId: 'd-cell', tags: ['membranes'] }],
    ['a tag', { tags: ['mine'] }, { topicId: 'd-cell', tags: ['mine', 'membranes'] }],
    ['another deck', { topicId: 'd-other' }, { topicId: 'd-other', tags: ['membranes'] }],
  ])('is left by Undo once it is also given %s by hand', async (_, byHand, left) => {
    createDocument(db, { id: 'd-other', userId: user.id, contentType: 'deck', title: 'Other' });
    await saveAtOnce();
    updateDocument(db, user.id, made()!.id, byHand);
    await act(async () => release());
    await waitFor(() => expect(made()).toMatchObject(left));

    await press('Undo');

    expect(await screen.findByText('Saved as a note. You’ve changed it since, so Undo left it as it is.')).toBeVisible();
    expect(made()).toMatchObject(left);
  });
});

test('the form opens again over its conversation with what was changed in it, once the app is closed half-way', async () => {
  await ask();
  await openForm();
  await typeInEditor('In my own words.');
  await reachesThePhone(db, 'In my own words.');
  await killApp(db);

  await openStudyAi();
  await editorPage();

  expect(editorText()).toBe('In my own words.');
  expect(screen.queryByText('These changes aren’t saved yet.')).toBeNull();
  await save();
  await screen.findByText('Saved as a note');
  expect(notes()).toEqual([expect.objectContaining({ content: 'In my own words.' })]);
});

test('a reply about drafts or changes can be copied, and isn’t offered as a note', async () => {
  const draft = { title: 'Crista', content: 'A fold.', subject: 'biology', deckId: null, deckSubject: null, deckFits: false, flashcard: { front: 'Crista?', back: 'A fold' } };
  createDocument(db, { id: 'n-crista', userId: user.id, contentType: 'note', title: 'Cristae', content: 'Folds.', tags: [] });
  network.agent = ({ messages }): AgentReply => {
    const last = messages.at(-1)!;
    if (last.role !== 'user') return { tokens: ['Done.'] };
    return last.content === 'Add crista'
      ? { toolCalls: [{ id: 'call_1', name: 'draft_note', arguments: JSON.stringify(draft) }] }
      : { toolCalls: [{ id: 'call_2', name: 'update_note', arguments: JSON.stringify({ id: 'n-crista', addTags: ['cells'] }) }] };
  };
  await openStudyAi();
  await send('Add crista');
  expect(await screen.findByRole('button', { name: 'Copy answer' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save as note' })).toBeNull();

  await send('Tag it cells');
  await fireEvent.press(await screen.findByRole('button', { name: 'Apply 1 change' }));

  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Copy answer' })).toHaveLength(2));
  expect(getDocument(db, user.id, 'n-crista')).toMatchObject({ tags: ['cells'] });
  expect(screen.queryByRole('button', { name: 'Save as note' })).toBeNull();
});
