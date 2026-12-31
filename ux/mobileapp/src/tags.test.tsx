import { createDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { acceptIdToken, contentServer, network, setOffline, user } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
});

function note(id: string, tags: string[], fields: Record<string, unknown> = {}, userId = user.id) {
  createDocument(db, { id, userId, contentType: 'note', title: id, content: '', tags, ...fields });
}

function seedTags() {
  note('krebs', ['exam-1', 'biology']);
  note('golgi', ['Biology']);
  note('cap', ['databases', 'exam-1']);
  note('old', ['biology', 'latin'], { isArchived: true });
  note('theirs', ['biology', 'secret'], {}, 'uid-2');
}

const tagsOf = (id: string, userId = user.id) => getDocument(db, userId, id)?.tags;
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const listed = () => screen.queryAllByTestId('tag').map((row) => within(row).getByTestId('tag-name').props.children);
const row = (name: string) => screen.queryAllByTestId('tag').find((each) => within(each).queryByText(`#${name}`))!;

async function openTags() {
  await renderRouter('./src/app', { initialUrl: '/all-notes' });
  await press('Tags');
  await press('Manage tags');
}

async function rename(from: string, to: string, save = 'Save') {
  await press(`Rename tag ${from}`);
  await fireEvent.changeText(screen.getByLabelText('Tag name'), to);
  await press(save);
}

test('All notes opens the tags, each once in any case, with how many notes have it, most used first', async () => {
  seedTags();
  await openTags();

  expect(screen).toHavePathname('/tags');
  expect(screen.getByRole('header', { name: 'Tags' })).toBeVisible();
  expect(listed()).toEqual(['#biology', '#exam-1', '#databases', '#latin']);
  expect(row('biology')).toHaveTextContent('#biology2 notes · 1 archived');
  expect(row('exam-1')).toHaveTextContent('#exam-12 notes');
  expect(row('databases')).toHaveTextContent('#databases1 note');
  expect(row('latin')).toHaveTextContent('#latin1 archived');
  await press('Back to all notes');
  expect(screen).toHavePathname('/all-notes');
});

test('a tag can be found by what is typed, in any case', async () => {
  seedTags();
  await openTags();

  await fireEvent.changeText(screen.getByLabelText('Find a tag'), 'BIO');
  expect(listed()).toEqual(['#biology']);

  await fireEvent.changeText(screen.getByLabelText('Find a tag'), 'nothing');
  expect(screen.getByText('No tags match.')).toBeVisible();
});

test('renaming a tag renames it on every note that has it, archived ones too, and on no one else’s', async () => {
  seedTags();
  await openTags();

  await press('Rename tag biology');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Tag name'), '  cells ');
  await press('Save');

  expect(listed()).toEqual(['#cells', '#exam-1', '#databases', '#latin']);
  expect(tagsOf('krebs')).toEqual(['exam-1', 'cells']);
  expect(tagsOf('golgi')).toEqual(['cells']);
  expect(tagsOf('old')).toEqual(['cells', 'latin']);
  expect(tagsOf('theirs', 'uid-2')).toEqual(['biology', 'secret']);
  expect(screen.queryByLabelText('Tag name')).toBeNull();
});

test('renaming a tag to one that exists says the two will merge, and leaves each note with one', async () => {
  seedTags();
  await openTags();

  await press('Rename tag exam-1');
  await fireEvent.changeText(screen.getByLabelText('Tag name'), 'databases');
  expect(screen.getByText('#databases already exists. Merging puts these 2 notes under it.')).toBeVisible();
  await press('Merge');

  expect(listed()).toEqual(['#biology', '#databases', '#latin']);
  expect(tagsOf('krebs')).toEqual(['databases', 'biology']);
  expect(tagsOf('cap')).toEqual(['databases']);
});

test('a rename can be cancelled', async () => {
  seedTags();
  await openTags();
  await press('Rename tag latin');
  await fireEvent.changeText(screen.getByLabelText('Tag name'), 'greek');

  await press('Cancel');

  expect(listed()).toContain('#latin');
  expect(tagsOf('old')).toEqual(['biology', 'latin']);
});

test('removing a tag asks first, naming how many notes, and keeps the notes', async () => {
  seedTags();
  await openTags();

  await press('Remove tag biology');
  expect(screen.getByRole('header', { name: 'Remove #biology?' })).toBeVisible();
  expect(screen.getByText('It comes off 3 notes, on every device. The notes stay.')).toBeVisible();
  await press('Keep tag');
  expect(tagsOf('golgi')).toEqual(['Biology']);

  await press('Remove tag biology');
  await press('Remove tag');

  expect(listed()).toEqual(['#exam-1', '#databases', '#latin']);
  expect(tagsOf('krebs')).toEqual(['exam-1']);
  expect(tagsOf('golgi')).toEqual([]);
  expect(tagsOf('old')).toEqual(['latin']);
});

test('a tag renamed offline reaches the server once back online', async () => {
  const server = (network.server = contentServer());
  setOffline(true);
  seedTags();
  await openTags();

  await rename('databases', 'storage');
  expect(listed()).toContain('#storage');
  await act(async () => setOffline(false));

  await waitFor(() => expect(server.get('cap')?.tags).toEqual(['storage', 'exam-1']));
});

test.each([
  ['Renaming', 'rename', () => rename('biology', 'cells')],
  ['Merging', 'merge', () => rename('biology', 'exam-1', 'Merge')],
  [
    'Removing',
    'remove',
    async () => {
      await press('Remove tag biology');
      await press('Remove tag');
    },
  ],
])('%s that fails part-way says so and changes nothing', async (_, action, change) => {
  seedTags();
  await openTags();
  db.run(sql`create trigger full_disk before update on content when new.id = 'old' begin select raise(fail, 'database or disk is full'); end`);

  await change();

  expect(screen.getByRole('alert')).toHaveTextContent(`Memory Lab couldn’t ${action} #biology. Nothing was changed. Try again.`);
  expect(tagsOf('krebs')).toEqual(['exam-1', 'biology']);
  expect(tagsOf('golgi')).toEqual(['Biology']);
});

test('a tag that goes from every note while it is being renamed says so', async () => {
  seedTags();
  await openTags();
  await press('Rename tag databases');

  updateDocument(db, user.id, 'cap', { tags: ['exam-1'] });
  await act(async () => contentChanged());

  expect(screen.getByRole('alert')).toHaveTextContent('No note has #databases any more, so nothing was changed.');
  expect(screen.queryByLabelText('Tag name')).toBeNull();
});

test('All notes is not narrowed again when another tag later takes the name of the one it was narrowed to', async () => {
  seedTags();
  await renderRouter('./src/app', { initialUrl: '/all-notes' });
  await press('Tags');
  await press('#databases');
  await press('Tags');
  await press('Manage tags');
  await press('Remove tag databases');
  await press('Remove tag');
  await press('Back to all notes');
  await press('Tags');
  await press('Manage tags');

  await rename('exam-1', 'databases');
  await press('Back to all notes');

  expect(screen.getByRole('link', { name: 'golgi' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '#databases' })).toBeNull();
});

test('what went wrong is said outside the list, so it shows however far down the list is', async () => {
  seedTags();
  await openTags();
  db.run(sql`create trigger full_disk before update on content when new.id = 'old' begin select raise(fail, 'database or disk is full'); end`);

  await rename('latin', 'greek');

  let above = screen.getByRole('alert').parent;
  for (; above; above = above.parent) expect(above.props.testID).not.toBe('tags');
  expect(within(screen.getByTestId('tags')).queryByRole('alert')).toBeNull();
});

test('All notes narrowed to a tag shows every note again once that tag is renamed', async () => {
  seedTags();
  await renderRouter('./src/app', { initialUrl: '/all-notes' });
  await press('Tags');
  await press('#databases');
  expect(screen.queryByRole('link', { name: 'krebs' })).toBeNull();
  await press('Tags');
  await press('Manage tags');

  await rename('databases', 'storage');
  await press('Back to all notes');

  expect(screen.getByRole('link', { name: 'krebs' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '#databases' })).toBeNull();
});
