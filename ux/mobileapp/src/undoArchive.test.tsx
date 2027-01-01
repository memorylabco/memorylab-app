import { createDocument, dueNotes, getDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';
import { router } from 'expo-router';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { initialSyncState, setSyncState } from './sync/syncState';
import { editorPage } from './test/editorPage';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-03-10T09:00:00.000Z'), advanceTimers: true });
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  server = network.server = contentServer();
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  for (const [id, title] of [['n-mito', 'Mitochondria'], ['n-ribo', 'Ribosomes']]) {
    createDocument(db, {
      id,
      userId: user.id,
      contentType: 'note',
      title,
      content: 'Written.',
      topicId: 'd-cell',
      reviewData: { nextReviewDate: '2026-03-09T09:00:00.000Z' },
    });
  }
});

afterEach(() => {
  db.run(sql`drop trigger if exists full_disk`);
  setSyncState(initialSyncState);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const message = () => screen.queryByLabelText('Message from Memory Lab');
const archived = (id: string) => getDocument(db, user.id, id)?.isArchived === true;
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

async function archiveNoteScreen(id = 'n-mito') {
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });
  await fireEvent.press(screen.getByRole('link', { name: getDocument(db, user.id, id)!.title }));
  await editorPage();
  await press('Archive note');
}

test('archiving a note says so on the screen it leaves for, and Undo brings it back to its deck and revision', async () => {
  await archiveNoteScreen();

  expect(screen).toHavePathname('/deck/d-cell');
  expect(message()).toHaveTextContent('Mitochondria archived.Undo');
  expect(screen.queryByRole('link', { name: 'Mitochondria' })).toBeNull();

  await press('Undo');

  expect(message()).toBeNull();
  expect(screen.getByRole('link', { name: 'Mitochondria' })).toBeVisible();
  expect(dueNotes(db, user.id).map(({ id }) => id).sort()).toEqual(['n-mito', 'n-ribo']);
});

test.each([
  ['Decks', '/decks', 'Options for Cell Biology'],
  ['its own screen', '/deck/d-cell', 'Deck options'],
])('archiving a deck from %s says it won’t come up in revision, and Undo brings it back', async (_, url, options) => {
  await renderRouter('./src/app', { initialUrl: url });
  await press(options);
  await press('Archive deck');

  expect(archived('d-cell')).toBe(true);
  expect(message()).toHaveTextContent('Cell Biology archived. It won’t come up in revision.Undo');
  await press('Undo');

  expect(archived('d-cell')).toBe(false);
  expect(message()).toBeNull();
});

test('archiving a note from its revision card says so, and Undo brings the note back while the session goes on without its card', async () => {
  await renderRouter('./src/app', { initialUrl: '/revision?decks=d-cell' });
  const first = screen.getByTestId('note-title').props.children;
  const id = first === 'Mitochondria' ? 'n-mito' : 'n-ribo';
  await press('More options');
  await press('Archive');

  expect(message()).toHaveTextContent(`${first} archived.Undo`);
  await press('Undo');

  expect(archived(id)).toBe(false);
  expect(screen.getByTestId('note-title').props.children).not.toBe(first);
});

// iOS floats the message in a window of its own.
function floating() {
  let around = message()?.parent;
  while (around && around.type !== 'RNSFullWindowOverlay') around = around.parent;
  return around ?? null;
}

test('during a session the message takes room of its own, covering no button, and floats once the session is over', async () => {
  await renderRouter('./src/app', { initialUrl: '/revision?decks=d-cell' });
  await press('More options');
  await press('Archive');
  expect(message()).toBeVisible();
  expect(floating()).toBeNull();

  await press('More options');
  await press('Archive');

  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(floating()).not.toBeNull();
});

test('a note archived over a session, from a note opened there, says so on the note it leaves for', async () => {
  await renderRouter('./src/app', { initialUrl: '/revision?decks=d-cell' });
  await act(async () => router.push('/note/n-mito'));
  await act(async () => router.push({ pathname: '/note/[id]', params: { id: 'n-ribo' } }));
  await waitFor(() => expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ribosomes'));
  await press('Archive note');

  expect(floating()).not.toBeNull();
});

test('over a tab the message sits just above the tab bar, and above the word that it can’t sync while that shows', async () => {
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await press('Options for Cell Biology');
  await press('Archive deck');
  const bar = StyleSheet.flatten(screen.getByRole('tab', { name: 'Decks' }).parent!.props.style).height as number;
  const above = () => (StyleSheet.flatten(message()!.parent!.props.style).bottom as number) - bar;
  const gap = above();
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThan(24);

  await act(() => setSyncState({ failing: true }));
  const notice = screen.getByRole('button', { name: 'Can’t sync. Your notes are saved on this phone.' });
  await fireEvent(notice.parent!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 375, height: 44 } } });

  expect(above()).toBe(gap + 44);
});

test('while the message floats, a screen reader can still reach the screen', async () => {
  await archiveNoteScreen();

  expect(floating()?.props.accessibilityContainerViewIsModal).toBe(false);
});

test('the message goes after a few seconds, and leaves the note archived', async () => {
  await archiveNoteScreen();

  await wait(4000);
  expect(message()).toBeVisible();
  await wait(2000);

  expect(message()).toBeNull();
  expect(archived('n-mito')).toBe(true);
});

test('the message is read out, and stays longer for someone using a screen reader', async () => {
  const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  await archiveNoteScreen();

  expect(said).toHaveBeenLastCalledWith('Mitochondria archived.');
  await wait(15_000);
  expect(message()).toBeVisible();
  await wait(10_000);
  expect(message()).toBeNull();
});

test('archiving a second note replaces the message with its own, which stays its full time and undoes only that note', async () => {
  await archiveNoteScreen();
  await wait(4000);
  await fireEvent.press(screen.getByRole('link', { name: 'Ribosomes' }));
  await editorPage();
  await press('Archive note');

  expect(message()).toHaveTextContent('Ribosomes archived.Undo');
  await wait(3000);
  await press('Undo');

  expect([archived('n-mito'), archived('n-ribo')]).toEqual([true, false]);
});

test('Undo that can’t be saved says it couldn’t bring the note back', async () => {
  await archiveNoteScreen();
  db.run(sql`create trigger full_disk before update on content begin select raise(fail, 'database or disk is full'); end`);

  await press('Undo');

  expect(message()).toHaveTextContent('Memory Lab couldn’t bring Mitochondria back. It’s in Decks, under Archived.');
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  expect(archived('n-mito')).toBe(true);
});

test('an archive undone offline is undone on the server once back online', async () => {
  await archiveNoteScreen();
  await waitFor(() => expect(server.get('n-mito')).toMatchObject({ isArchived: true }));
  await act(async () => setOffline(true));

  await press('Undo');
  expect(server.get('n-mito')).toMatchObject({ isArchived: true });

  await act(async () => setOffline(false));
  await waitFor(() => expect(server.get('n-mito')).toMatchObject({ isArchived: false }));
});
