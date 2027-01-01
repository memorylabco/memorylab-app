import { createDocument, documentsToPush, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';

import { openAppDatabase } from './storage/appDatabase';
import { contentWritten } from './storage/useContent';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { onThePhone } from './test/onThePhone';
import { act, cleanup, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  db.run(sql`delete from deck_suggestions`);
  await signedIn();
  deck('deck-cells', 'Cell Biology');
  deck('deck-spanish', 'Spanish');
  deck('deck-old', 'Old course', { isArchived: true });
  network.suggest = ({ title }) => ({ deckId: title.startsWith('Ser') ? 'deck-spanish' : 'deck-cells', tags: [] });
});

function deck(id: string, title: string, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'deck', title, ...fields });
}

function note(id: string, title: string, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'note', title, content: 'Some text', topicId: null, tags: [], ...fields });
}

function twoNotes() {
  note('atp', 'ATP yield', { content: 'Roughly 30 ATP, see [[n9|glycolysis]].' });
  note('ser', 'Ser vs estar');
}

const asked = () => network.requests.filter((request) => request.body?.preset === 'capture-suggest').map((request) => request.body.capture);
const deckOf = (id: string) => getDocument(db, user.id, id)?.topicId;
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
// renderRouter fakes the timers.
const settle = () => act(() => jest.advanceTimersByTimeAsync(50));

async function change(write: () => void) {
  await act(async () => {
    write();
    contentWritten();
  });
}

/** Keeps the AI's replies back until released. */
function holdReplies() {
  let release!: () => void;
  network.heldPath = { path: '/ai/completion', until: new Promise<void>((resolve) => (release = resolve)) };
  return async () => {
    network.heldPath = undefined;
    await act(async () => release());
    await settle();
  };
}

async function openUngrouped() {
  await renderRouter('./src/app', { initialUrl: '/all-notes' });
  await press(/^Ungrouped/);
}

test('Ungrouped shows the deck the AI suggests for each note, asked with the decks not archived and no links', async () => {
  twoNotes();
  note('filed', 'Mitosis', { topicId: 'deck-cells' });
  await openUngrouped();

  expect(within(await button('Move ATP yield to Cell Biology')).getByText('Cell Biology')).toBeVisible();
  expect(await button('Move Ser vs estar to Spanish')).toBeVisible();
  expect(asked()).toHaveLength(2);
  expect(asked().find((capture) => capture.noteId === 'atp')).toEqual({
    noteId: 'atp',
    title: 'ATP yield',
    content: 'Roughly 30 ATP, see glycolysis.',
    decks: [
      { id: 'deck-cells', title: 'Cell Biology' },
      { id: 'deck-spanish', title: 'Spanish' },
    ],
    tags: [],
  });
  expect(screen.getByText(/Dashed decks are AI suggestions/)).toBeVisible();
});

test('tapping the deck suggested moves the note there, to be uploaded', async () => {
  twoNotes();
  await openUngrouped();

  await press('Move ATP yield to Cell Biology');

  expect(deckOf('atp')).toBe('deck-cells');
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain('atp');
  expect(screen.getByText('ATP yield moved to Cell Biology.')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'ATP yield' })).toBeNull();
  expect(deckOf('ser')).toBeNull();
});

test('another deck can be chosen instead', async () => {
  twoNotes();
  await openUngrouped();

  await press('Choose another deck for ATP yield');
  expect(screen.getAllByRole('button', { name: /^Move to / }).map((option) => option.props.accessibilityLabel)).toEqual([
    'Move to Cell Biology',
    'Move to Spanish',
  ]);
  await press('Move to Spanish');

  expect(deckOf('atp')).toBe('deck-spanish');
  expect(screen.getByText('ATP yield moved to Spanish.')).toBeVisible();
});

test('a note is asked about once, until its text changes, and shows no deck for its old text', async () => {
  twoNotes();
  await openUngrouped();
  await button('Move ATP yield to Cell Biology');
  await button('Move Ser vs estar to Spanish');
  await cleanup();

  await openUngrouped();
  await button('Move ATP yield to Cell Biology');
  await settle();
  expect(asked()).toHaveLength(2);

  const release = holdReplies();
  await change(() => updateDocument(db, user.id, 'atp', { content: 'About 32 ATP per glucose.' }));
  await waitFor(() => expect(asked()).toHaveLength(3));
  expect(asked()[2]).toMatchObject({ noteId: 'atp', content: 'About 32 ATP per glucose.' });
  expect(screen.queryByRole('button', { name: 'Move ATP yield to Cell Biology' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Move Ser vs estar to Spanish' })).toBeVisible();
  await release();
  expect(await button('Move ATP yield to Cell Biology')).toBeVisible();
});

test('a note the AI has no deck for is not asked about again', async () => {
  note('odd', 'Shopping list');
  network.suggest = () => ({ deckId: null, tags: [] });
  await openUngrouped();
  await waitFor(() => expect(asked()).toHaveLength(1));
  await settle();
  await cleanup();

  await openUngrouped();
  await settle();

  expect(asked()).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /^Move Shopping list/ })).toBeNull();
});

test('a reply about text the note no longer has is not shown', async () => {
  note('atp', 'ATP yield');
  const release = holdReplies();
  await openUngrouped();
  await waitFor(() => expect(asked()).toHaveLength(1));
  network.suggest = ({ title }) => ({ deckId: title === 'Ser' ? 'deck-spanish' : 'deck-cells', tags: [] });
  network.heldPath = undefined;
  await change(() => updateDocument(db, user.id, 'atp', { title: 'Ser' }));
  await button('Move Ser to Spanish');

  await release();

  expect(screen.getByRole('button', { name: 'Move Ser to Spanish' })).toBeVisible();
});

test('nothing is asked while offline, which the screen says, and the notes are asked about once back online', async () => {
  twoNotes();
  setOffline(true);
  await openUngrouped();
  await settle();

  expect(screen.getByText(/You’re offline, so AI suggestions are paused/)).toBeVisible();
  expect(asked()).toEqual([]);

  await act(async () => setOffline(false));
  expect(await button('Move ATP yield to Cell Biology')).toBeVisible();
  expect(asked()).toHaveLength(2);
});

test('nothing is asked outside Ungrouped, nor with no deck to suggest', async () => {
  twoNotes();
  await renderRouter('./src/app', { initialUrl: '/all-notes' });
  await settle();
  expect(asked()).toEqual([]);

  await change(() => {
    for (const id of ['deck-cells', 'deck-spanish']) updateDocument(db, user.id, id, { isArchived: true });
  });
  await press(/^Ungrouped/);
  await settle();
  expect(asked()).toEqual([]);
});

test('notes are asked about three at a time, and no more once another filter is picked', async () => {
  for (let i = 1; i <= 8; i++) note(`n${i}`, `Note ${i}`);
  const release = holdReplies();
  await openUngrouped();
  await waitFor(() => expect(asked()).toHaveLength(3));
  await settle();
  expect(asked()).toHaveLength(3);

  await press(/^All ·/);
  await release();
  expect(asked()).toHaveLength(3);

  await press(/^Ungrouped/);
  await waitFor(() => expect(asked()).toHaveLength(8));
});

test('no more notes are asked about while a note is open over the list', async () => {
  for (let i = 1; i <= 8; i++) note(`n${i}`, `Note ${i}`);
  const release = holdReplies();
  await openUngrouped();
  await waitFor(() => expect(asked()).toHaveLength(3));

  await fireEvent.press(screen.getByRole('link', { name: 'Note 1' }));
  expect(screen).toHavePathname('/note/n1');
  await release();

  expect(asked()).toHaveLength(3);
});

test('when the AI fails nothing is said, and the note can still be moved by hand', async () => {
  note('atp', 'ATP yield');
  network.suggestFails = 502;
  await openUngrouped();
  await waitFor(() => expect(asked()).toHaveLength(1));
  await settle();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Move ATP yield/ })).toBeNull();

  await press('Select');
  await press('Select all');
  await press('Move');
  await press('Move to Spanish');

  expect(deckOf('atp')).toBe('deck-spanish');
});

test('a suggestion goes while notes are being selected, and when its deck is archived', async () => {
  note('atp', 'ATP yield');
  await openUngrouped();
  await button('Move ATP yield to Cell Biology');

  await press('Select');
  expect(screen.queryByRole('button', { name: /^Move ATP yield/ })).toBeNull();
  await press('Cancel selecting');
  expect(screen.getByRole('button', { name: 'Move ATP yield to Cell Biology' })).toBeVisible();

  await change(() => updateDocument(db, user.id, 'deck-cells', { isArchived: true }));
  expect(screen.queryByRole('button', { name: /^Move ATP yield/ })).toBeNull();
});

test('a phone too full to keep an answer still shows it', async () => {
  note('atp', 'ATP yield');
  db.run(sql`create trigger full_disk before insert on deck_suggestions begin select raise(fail, 'database or disk is full'); end`);
  await openUngrouped();

  expect(await button('Move ATP yield to Cell Biology')).toBeVisible();
});

describe('signing out', () => {
  async function signOut() {
    db.update(content).set({ pendingPush: false }).run();
    await renderRouter('./src/app', { initialUrl: '/profile' });
    await press('Sign out');
    await button('Continue with Google');
  }

  test('removes the answers kept', async () => {
    note('atp', 'ATP yield');
    await openUngrouped();
    await button('Move ATP yield to Cell Biology');
    await cleanup();
    expect(onThePhone(db)).toContain('deck-cells');

    await signOut();

    expect(onThePhone(db)).not.toContain('deck-cells');
  });

  test('keeps nothing of an answer that comes as the account leaves', async () => {
    note('atp', 'ATP yield');
    const release = holdReplies();
    await openUngrouped();
    await waitFor(() => expect(asked()).toHaveLength(1));

    db.delete(content).run();
    await release();

    expect(onThePhone(db)).not.toContain('deck-cells');
  });
});

describe('Home', () => {
  const openHome = () => renderRouter('./src/app', { initialUrl: '/' });

  test('says how many notes are in no deck, and opens them', async () => {
    twoNotes();
    note('gone', 'Deck deleted', { topicId: 'deck-gone' });
    note('filed', 'Mitosis', { topicId: 'deck-cells' });
    note('shelved', 'Shelved', { topicId: 'deck-old' });
    await openHome();

    await fireEvent.press(screen.getByRole('link', { name: /^3 notes aren’t in a deck yet/ }));

    expect(screen).toHavePathname('/all-notes');
    expect(screen.getByRole('button', { name: 'Ungrouped · 3' })).toBeSelected();
    expect(screen.queryByRole('link', { name: 'Mitosis' })).toBeNull();
    expect(await button('Move ATP yield to Cell Biology')).toBeVisible();
    await press('Back');
    expect(screen).toHavePathname('/');
  });

  test('says nothing of them when every note is in a deck', async () => {
    note('filed', 'Mitosis', { topicId: 'deck-cells' });
    await openHome();

    expect(screen.queryByText(/in a deck yet/)).toBeNull();
  });
});
