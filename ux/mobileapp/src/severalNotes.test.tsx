import { createDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';
import { DeviceEventEmitter } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { acceptIdToken, contentServer, network, setOffline, user } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

jest.mock('react-native/Libraries/Utilities/BackHandler', () =>
  jest.requireActual('react-native/Libraries/Utilities/BackHandler.android'),
);

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  createDocument(db, { id: 'bio', userId: user.id, contentType: 'deck', title: 'Biology' });
  createDocument(db, { id: 'chem', userId: user.id, contentType: 'deck', title: 'Chemistry' });
  createDocument(db, { id: 'old', userId: user.id, contentType: 'deck', title: 'Old course', isArchived: true });
  note('krebs', { topicId: 'bio', tags: ['exam'] });
  note('golgi', { topicId: 'bio' });
  note('moles');
});

function note(id: string, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'note', title: id, content: 'Text', topicId: null, tags: [], ...fields });
}

const stored = (id: string) => getDocument(db, user.id, id);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const row = (name: string) => screen.getByRole('checkbox', { name });
const open = () => renderRouter('./src/app', { initialUrl: '/all-notes' });
const selecting = () => screen.queryByRole('button', { name: 'Cancel selecting' }) !== null;

async function select(...names: string[]) {
  await open();
  await press('Select');
  for (const name of names) await fireEvent.press(row(name));
}

test('Select turns each note into one to tick, saying whether it is, and Cancel goes back to opening them', async () => {
  await open();
  await press('Select');

  expect(screen.getByText('None selected')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
  expect(row('krebs')).not.toBeChecked();
  await fireEvent.press(row('krebs'));
  expect(row('krebs')).toBeChecked();
  expect(screen.getByText('1 selected')).toBeVisible();
  await fireEvent.press(row('krebs'));
  expect(row('krebs')).not.toBeChecked();

  await press('Cancel selecting');
  await fireEvent.press(screen.getByRole('link', { name: 'krebs' }));
  expect(screen).toHavePathname('/note/krebs');
});

// Held until what a long press does has been drawn, then let go, as a finger does. A row keeps its press as it changes.
async function hold(name: string) {
  const touch = { persist: () => {}, currentTarget: { measure: () => {} }, nativeEvent: {} };
  const held = () => screen.getByLabelText(name);
  jest.useFakeTimers();
  await fireEvent(held(), 'responderGrant', touch);
  await act(() => jest.advanceTimersByTimeAsync(800));
  await fireEvent(held(), 'responderRelease', touch);
  await act(() => jest.advanceTimersByTimeAsync(800));
  jest.useRealTimers();
}

test('a long press on a note starts selecting with that note, which stays selected as the finger lifts', async () => {
  await open();

  await hold('golgi');

  expect(screen).toHavePathname('/all-notes');
  expect(row('golgi')).toBeChecked();
  expect(row('krebs')).not.toBeChecked();
});

test('while selecting, a note held is ticked once, as one tapped is', async () => {
  await select();

  await hold('krebs');

  expect(row('krebs')).toBeChecked();
});

test('Android’s back stops selecting before it leaves All notes', async () => {
  await select('krebs');

  await act(async () => void DeviceEventEmitter.emit('hardwareBackPress'));

  expect(selecting()).toBe(false);
  expect(screen).toHavePathname('/all-notes');
});

test('Select all takes the notes a filter shows, and one that leaves the list leaves the selection', async () => {
  await open();
  await press('Ungrouped · 1');
  await press('Select');
  await press('Select all');
  expect(screen.getByText('1 selected')).toBeVisible();

  await press('All · 3');
  expect(row('moles')).toBeChecked();
  expect(row('krebs')).not.toBeChecked();
  await press('Select all');
  expect(screen.getByText('3 selected')).toBeVisible();

  updateDocument(db, user.id, 'moles', { isArchived: true });
  await act(async () => contentChanged());
  expect(screen.getByText('2 selected')).toBeVisible();
});

test('with none selected, no action can be pressed', async () => {
  await open();
  await press('Select');

  for (const name of ['Tag', 'Move', 'Archive', 'Delete']) expect(screen.getByRole('button', { name })).toBeDisabled();
});

test('the notes selected are tagged with a tag picked or typed, and one that has it is left as it was', async () => {
  await select('krebs', 'golgi');
  const before = stored('krebs');

  await press('Tag');
  await press('Add tag exam');

  expect(stored('golgi')?.tags).toEqual(['exam']);
  expect(stored('krebs')).toEqual(before);
  expect(stored('moles')?.tags).toEqual([]);
  expect(screen.getByText('1 note tagged #exam.')).toBeVisible();
  expect(selecting()).toBe(false);

  await press('Select');
  await press('Select all');
  await press('Tag');
  await fireEvent.changeText(screen.getByLabelText('New tag'), ' week 3 ');
  await press('Add tag');
  expect(stored('krebs')?.tags).toEqual(['exam', 'week 3']);
  expect(stored('moles')?.tags).toEqual(['week 3']);
  expect(screen.getByText('3 notes tagged #week 3.')).toBeVisible();
});

test('the notes selected move to a deck, or out of theirs', async () => {
  await select('krebs', 'moles');

  await press('Move');
  expect(screen.queryByRole('button', { name: 'Move to Old course' })).toBeNull();
  await press('Move to Chemistry');

  expect(stored('krebs')?.topicId).toBe('chem');
  expect(stored('moles')?.topicId).toBe('chem');
  expect(stored('golgi')?.topicId).toBe('bio');
  expect(screen.getByText('2 notes moved to Chemistry.')).toBeVisible();

  await press('Select');
  await fireEvent.press(row('krebs'));
  await press('Move');
  await press('Move to Ungrouped');
  expect(stored('krebs')?.topicId).toBeNull();
  expect(screen.getByText('1 note moved to Ungrouped.')).toBeVisible();
});

test('archiving the notes selected offers Undo, which brings back those and no other', async () => {
  note('archived-before', { isArchived: true });
  await select('krebs', 'golgi');

  await press('Archive');

  expect(stored('krebs')?.isArchived).toBe(true);
  expect(screen.queryByRole('link', { name: 'krebs' })).toBeNull();
  expect(screen.getByText('2 notes archived.')).toBeVisible();
  await press('Undo');

  expect(stored('krebs')?.isArchived).toBe(false);
  expect(stored('golgi')?.isArchived).toBe(false);
  expect(stored('archived-before')?.isArchived).toBe(true);
  expect(screen.getByRole('link', { name: 'krebs' })).toBeVisible();
  expect(screen.queryByText('2 notes archived.')).toBeNull();
});

test('deleting the notes selected asks first, with how many', async () => {
  await select('krebs', 'golgi');

  await press('Delete');
  expect(screen.getByRole('header', { name: 'Delete 2 notes?' })).toBeVisible();
  await press('Keep notes');
  expect(stored('krebs')).toBeDefined();
  expect(screen.getByText('2 selected')).toBeVisible();

  await press('Delete');
  await press('Delete 2 notes');
  expect(stored('krebs')).toBeUndefined();
  expect(stored('golgi')).toBeUndefined();
  expect(stored('moles')).toBeDefined();
  expect(screen.getByText('2 notes deleted.')).toBeVisible();
});

// A deck's note leaves what Ungrouped shows, and another selected before comes into it.
async function swapUnder(question: string) {
  note('atoms');
  updateDocument(db, user.id, 'atoms', { topicId: 'bio' });
  await select('moles', 'atoms');
  await press('Ungrouped · 1');
  expect(screen.getByText('1 selected')).toBeVisible();
  await press(question);
  updateDocument(db, user.id, 'moles', { topicId: 'bio' });
  updateDocument(db, user.id, 'atoms', { topicId: null });
  await act(async () => contentChanged());
}

test.each([
  ['Delete', () => screen.queryByRole('header', { name: 'Delete 1 note?' })],
  ['Tag', () => screen.queryByRole('header', { name: 'Tag 1 note' })],
  ['Move', () => screen.queryByRole('header', { name: 'Move 1 note' })],
])('%s asked of notes that a sync then changes for others closes, says so and does nothing', async (question, asked) => {
  await swapUnder(question);

  expect(asked()).toBeNull();
  expect(screen.getByText('The notes selected have changed, so nothing was done.')).toBeVisible();
  expect(stored('moles')).toMatchObject({ topicId: 'bio', tags: [] });
  expect(stored('atoms')).toMatchObject({ topicId: null, tags: [] });
});

test('a question stays open while the notes it asks about are edited elsewhere, which reorders them', async () => {
  const order = () => screen.getAllByRole('checkbox').map((each) => each.props.accessibilityLabel as string);
  await select('krebs', 'golgi', 'moles');
  await press('Delete');
  const last = order().at(-1)!;

  const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  updateDocument(db, user.id, last, { content: 'Edited elsewhere' });
  later.mockRestore();
  await act(async () => contentChanged());
  expect(order()[0]).toBe(last);

  await press('Delete 3 notes');
  for (const id of ['krebs', 'golgi', 'moles']) expect(stored(id)).toBeUndefined();
});

test.each([
  ['tag', async () => (await press('Tag'), press('Add tag exam'))],
  ['move', async () => (await press('Move'), press('Move to Chemistry'))],
  ['archive', () => press('Archive')],
  ['delete', async () => (await press('Delete'), press('Delete 2 notes'))],
])('a %s that fails part-way says so, changes no note and keeps the selection', async (action, act) => {
  await select('golgi', 'moles');
  const before = [stored('golgi'), stored('moles')];
  db.run(sql`create trigger full_disk before update on content when new.id = 'moles' begin select raise(fail, 'database or disk is full'); end`);

  await act();

  expect(screen.getByRole('alert')).toHaveTextContent(`Memory Lab couldn’t ${action} those notes. Nothing was changed. Try again.`);
  expect([stored('golgi'), stored('moles')]).toEqual(before);
  expect(screen.getByText('2 selected')).toBeVisible();
});

test('what is done offline reaches the server once back online', async () => {
  const server = (network.server = contentServer());
  setOffline(true);
  await select('krebs', 'golgi');
  await press('Archive');

  await act(async () => setOffline(false));

  await waitFor(() => expect(server.get('krebs')).toMatchObject({ isArchived: true }));
  expect(server.get('golgi')).toMatchObject({ isArchived: true });
});
