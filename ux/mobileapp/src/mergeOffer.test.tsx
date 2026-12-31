import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import type { ConnectionFields } from '@memorylab/core';
import {
  changeAiMode,
  createDocument,
  deleteDocument,
  documentsToPush,
  getDocument,
  noteConnections,
  saveConnection,
  type Database,
} from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';
import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText } from './test/editorPage';
import { acceptIdToken, contentServer, network, setOffline, user, type ContentServer } from './test/fakes';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  await signedIn();
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  db.run(sql`drop trigger if exists full_disk`);
});

function seedNote(id: string, title: string, fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'note', title, content: '', tags: [], ...fields });
}

const connect = (fields: ConnectionFields) => saveConnection(db, user.id, fields);

const sameIdea = {
  relation: 'sameIdea',
  reason: 'Both say that reviews should be spread out over time.',
  madeBy: 'ai',
  model: 'gpt-5-mini',
  confidence: 0.96,
} as const;

/** An older note, and a newer one the AI found repeats it. */
function seedRepeat() {
  seedNote('older', 'Spaced repetition', { content: 'Reviews spread out over days beat cramming.', tags: ['memory'] });
  seedNote('newer', 'Spacing effect', { content: 'Spacing reviews out helps them stick.', tags: ['study'] });
  connect({ ...sameIdea, fromNoteId: 'newer', toNoteId: 'older', state: 'toMerge' });
}

async function openNote(id: string) {
  await renderRouter('./src/app', { initialUrl: `/note/${id}` });
  await editorPage();
}

const offer = () => screen.queryByLabelText('Merge offer');
const merging = () => screen.queryByLabelText('The merged note');
const startMerge = () => fireEvent.press(within(offer()!).getByRole('button', { name: 'Merge…' }));
const connectionsList = () => screen.getByLabelText('Connections');
const listed = () =>
  within(connectionsList())
    .queryAllByRole('link')
    .map((link) => link.props.accessibilityLabel.split('. ')[0]);

test('a note that repeats an older one asks on its screen to merge with it, saying why', async () => {
  seedRepeat();

  await openNote('newer');

  expect(within(offer()!).getByRole('header', { name: 'Merge with “Spaced repetition”?' })).toBeVisible();
  expect(within(offer()!).getByText('Both say that reviews should be spread out over time.')).toBeVisible();
  expect(within(offer()!).getByRole('button', { name: 'Merge…' })).toBeVisible();
  expect(within(offer()!).getByRole('button', { name: 'Keep both' })).toBeVisible();
});

test('the older note, and notes with no offer to merge, offer nothing', async () => {
  seedRepeat();
  seedNote('archived', 'Archived note', { isArchived: true });
  seedNote('deleted', 'Deleted note');
  seedNote('outdated', 'Outdated offer');
  seedNote('applied', 'Same idea, kept');
  seedNote('plain', 'No connections');
  connect({ ...sameIdea, fromNoteId: 'archived', toNoteId: 'older', state: 'toMerge' });
  connect({ ...sameIdea, fromNoteId: 'plain', toNoteId: 'deleted', state: 'toMerge' });
  deleteDocument(db, user.id, 'deleted');
  connect({ ...sameIdea, fromNoteId: 'outdated', toNoteId: 'older', state: 'outdated' });
  connect({ ...sameIdea, fromNoteId: 'applied', toNoteId: 'older', state: 'applied' });

  for (const id of ['older', 'outdated', 'applied', 'plain']) {
    await openNote(id);
    expect(offer()).toBeNull();
    await screen.unmount();
  }
});

test.each(['copilot', 'autopilot'] as const)(
  'under %s, Merge shows the note the two will become and changes nothing until it is confirmed',
  async (mode) => {
    changeAiMode(db, user.id, mode);
    seedRepeat();
    await openNote('newer');

    await startMerge();

    expect(screen.getByRole('header', { name: 'Merge into “Spaced repetition”?' })).toBeVisible();
    expect(screen.getByText('“Spacing effect” is deleted. Its connections and links move to “Spaced repetition”.')).toBeVisible();
    const note = merging()!;
    expect(within(note).getByText('Spaced repetition')).toBeVisible();
    expect(within(note).getByText('Reviews spread out over days beat cramming.\nSpacing reviews out helps them stick.')).toBeVisible();
    expect(within(note).getByText('#memory #study')).toBeVisible();
    expect(getDocument(db, user.id, 'newer')).toBeDefined();
    expect(noteConnections(db, user.id, 'newer')).toEqual([expect.objectContaining({ state: 'toMerge' })]);
  },
);

test('Merge shows the cards the merged note will have', async () => {
  seedNote('older', 'Spaced repetition', { content: 'Reviews spread out over days beat cramming.', cloze: { text: 'Spread {{c1::reviews}} out.' } });
  seedNote('newer', 'Spaced repetition', {
    content: 'Spacing reviews out helps them stick.',
    flashcard: { front: 'Why space reviews?', back: 'They stick longer.' },
  });
  connect({ ...sameIdea, fromNoteId: 'newer', toNoteId: 'older', state: 'toMerge' });
  await openNote('newer');

  await startMerge();

  const note = merging()!;
  expect(within(note).getByText('Flashcard')).toBeVisible();
  expect(within(note).getByText('Why space reviews? → They stick longer.')).toBeVisible();
  expect(within(note).getByText('Cloze')).toBeVisible();
  expect(within(note).getByText('Spread {{c1::reviews}} out.')).toBeVisible();
});

test('cancelling the merge leaves both notes and the offer as they were', async () => {
  seedRepeat();
  await openNote('newer');
  await startMerge();

  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

  expect(merging()).toBeNull();
  expect(offer()).not.toBeNull();
  expect(getDocument(db, user.id, 'newer')).toMatchObject({ content: 'Spacing reviews out helps them stick.' });
  expect(getDocument(db, user.id, 'older')).toMatchObject({ content: 'Reviews spread out over days beat cramming.' });
  expect(noteConnections(db, user.id, 'newer')).toEqual([expect.objectContaining({ state: 'toMerge' })]);
});

test('a confirmed merge opens the older note with both texts and tags and the newer note’s connections, and syncs', async () => {
  const server: ContentServer = (network.server = contentServer());
  seedRepeat();
  seedNote('leitner', 'Leitner boxes');
  connect({ ...sameIdea, fromNoteId: 'leitner', toNoteId: 'newer', relation: 'exampleOf', state: 'applied' });
  await openNote('newer');
  await waitFor(() => expect(server.get('newer')).toBeDefined());

  await startMerge();
  await fireEvent.press(screen.getByRole('button', { name: 'Merge' }));

  await waitFor(() => expect(screen).toHavePathname('/note/older'));
  await waitFor(() => expect(screen.getByLabelText('Title')).toHaveDisplayValue('Spaced repetition'));
  await waitFor(() => expect(editorText()).toContain('Spacing reviews out helps them stick.'));
  expect(editorText()).toContain('Reviews spread out over days beat cramming.');
  expect(listed()).toEqual(['Leitner boxes']);
  expect(offer()).toBeNull();
  expect(getDocument(db, user.id, 'newer')).toBeUndefined();
  expect(getDocument(db, user.id, 'older')).toMatchObject({ tags: ['memory', 'study'] });
  await waitFor(() => expect(server.get('newer')).toMatchObject({ _deleted: true }));
  expect(server.get('older')).toMatchObject({ tags: ['memory', 'study'] });
  expect(documentsToPush(db, user.id)).toEqual([]);
});

test('closing the note the merge opened goes back to where the merged note was opened from', async () => {
  seedRepeat();
  await renderRouter('./src/app', { initialUrl: '/all-notes' });
  await fireEvent.press(await screen.findByRole('link', { name: 'Spacing effect' }));
  await editorPage();

  await startMerge();
  await fireEvent.press(screen.getByRole('button', { name: 'Merge' }));
  await waitFor(() => expect(screen).toHavePathname('/note/older'));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  await waitFor(() => expect(screen).toHavePathname('/all-notes'));
});

// The disk fills as the merge writes the one note, whichever it writes first.
const fullDiskOn = (id: string) =>
  sql.raw(`create trigger full_disk before update on content when old.id = '${id}' begin select raise(fail, 'database or disk is full'); end`);

test.each(['older', 'newer'])(
  'a merge that fails as it writes the %s note says so, leaves both notes as they were, and merges on the next try',
  async (id) => {
    seedRepeat();
    await openNote('newer');
    db.run(fullDiskOn(id));

    await startMerge();
    await fireEvent.press(screen.getByRole('button', { name: 'Merge' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t merge these notes. Try again.');
    expect(screen).toHavePathname('/note/newer');
    expect(getDocument(db, user.id, 'older')).toMatchObject({ content: 'Reviews spread out over days beat cramming.', tags: ['memory'] });
    expect(getDocument(db, user.id, 'newer')).toMatchObject({ content: 'Spacing reviews out helps them stick.' });
    expect(noteConnections(db, user.id, 'newer')).toEqual([expect.objectContaining({ state: 'toMerge' })]);
    db.run(sql`drop trigger full_disk`);
    await startMerge();
    await fireEvent.press(screen.getByRole('button', { name: 'Merge' }));

    await waitFor(() => expect(screen).toHavePathname('/note/older'));
    expect(getDocument(db, user.id, 'newer')).toBeUndefined();
  },
);

test('keeping both that fails to save says so, keeps the offer, and keeps both on the next tap', async () => {
  seedRepeat();
  await openNote('newer');
  const [offered] = noteConnections(db, user.id, 'newer');
  db.run(fullDiskOn(offered!.id));

  await fireEvent.press(within(offer()!).getByRole('button', { name: 'Keep both' }));

  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t keep both notes. Try again.');
  expect(noteConnections(db, user.id, 'newer')).toEqual([expect.objectContaining({ state: 'toMerge' })]);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(within(offer()!).getByRole('button', { name: 'Keep both' }));

  await waitFor(() => expect(offer()).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(listed()).toEqual(['Spaced repetition']);
});

test('keeping both connects the two notes as the same idea, stops offering the merge, and syncs', async () => {
  const server: ContentServer = (network.server = contentServer());
  seedRepeat();
  await openNote('newer');

  await fireEvent.press(within(offer()!).getByRole('button', { name: 'Keep both' }));

  await waitFor(() => expect(offer()).toBeNull());
  expect(listed()).toEqual(['Spaced repetition']);
  expect(within(connectionsList()).getByText('Spacing effect is the same idea as Spaced repetition')).toBeVisible();
  expect(getDocument(db, user.id, 'newer')).toBeDefined();
  const [kept] = noteConnections(db, user.id, 'newer');
  await waitFor(() => expect(server.get(kept!.id)).toMatchObject({ state: 'applied', relation: 'sameIdea' }));
});

test('an offer synced from the server shows on the open note', async () => {
  const server: ContentServer = (network.server = contentServer());
  seedNote('older', 'Spaced repetition');
  seedNote('newer', 'Spacing effect');
  await openNote('newer');
  await waitFor(() => expect(server.get('newer')).toBeDefined());
  expect(offer()).toBeNull();

  server.save({
    id: 'connection-5-newer-older',
    contentType: 'connection',
    fromNoteId: 'newer',
    toNoteId: 'older',
    fromQuestion: null,
    toQuestion: null,
    ...sameIdea,
    state: 'toMerge',
    updatedAt: Date.now(),
  });
  await act(async () => setOffline(true));
  await act(async () => setOffline(false));

  await waitFor(() => expect(offer()).not.toBeNull());
  expect(within(offer()!).getByRole('header', { name: 'Merge with “Spaced repetition”?' })).toBeVisible();
});
