import { sql } from 'drizzle-orm';
import { AppState, Dimensions, Platform, StyleSheet, type AppStateStatus } from 'react-native';
import { act, fireEvent, renderRouter, screen, within } from './test/router';

import { createDocument, getDocument, stopRevising, topics, updateDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { content } from '@memorylab/storage/schema';
import { hideKeyboard, showKeyboard, user } from './test/fakes';
import { scrollToEnd } from './test/scroll';
import { signedIn } from './test/signedIn';
import { restoreTimeZone, setTimeZone } from './test/timeZone';

const other = 'uid-2';

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-03-01T09:00:00.000Z'), advanceTimers: true });
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
  setWindowSize(390, 844);
});

afterEach(() => {
  restoreTimeZone();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function setWindowSize(width: number, height: number) {
  const get = Dimensions.get;
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation((dim) => (dim === 'window' ? { width, height, scale: 2, fontScale: 1 } : get(dim)));
}

function topic(id: string, title: string, fields: Record<string, unknown> = {}, userId = user.id) {
  return createDocument(db, { id, userId, contentType: 'topic', title, ...fields });
}

function deck(id: string, title: string, fields: Record<string, unknown> = {}, userId = user.id) {
  return createDocument(db, { id, userId, contentType: 'deck', title, ...fields });
}

function note(id: string, title: string, fields: Record<string, unknown> = {}, userId = user.id) {
  return createDocument(db, { id, userId, contentType: 'note', title, content: '', ...fields });
}

const yesterday = { nextReviewDate: '2026-02-28T09:00:00.000Z' };
const inTwoDays = { nextReviewDate: '2026-03-03T09:00:00.000Z' };

function seedLibrary() {
  topic('t-bio', 'Biology');
  topic('t-lang', 'Languages');
  topic('t-es', 'Spanish', { parentId: 't-lang' });
  deck('d-cell', 'Cell Biology', { topicId: 't-bio', customization: { color: '#FBA73B' } });
  deck('d-gen', 'Genetics', { topicId: 't-bio' });
  deck('d-verbs', 'Spanish verbs', { topicId: 't-es' });
  deck('d-loose', 'Loose ends');
  note('n-mito', 'Mitochondria', {
    topicId: 'd-cell',
    content: 'Two membranes; the inner one folds into cristae',
    flashcard: { front: 'What makes ATP?', back: 'Mitochondria' },
    cloze: { text: '{{c1::Mitochondria}} make ATP', answers: ['Mitochondria'] },
    reviewData: yesterday,
  });
  note('n-ribo', 'Ribosomes', { topicId: 'd-cell', reviewData: inTwoDays });
  note('n-ser', 'Ser and estar', { topicId: 'd-verbs' });
}

const section = (title: string) => screen.getByLabelText(`${title} decks`);

test('the Decks tab lists each topic with its decks, a nested topic as its path, and decks with no topic', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(within(section('Biology')).getByText('Cell Biology')).toBeVisible();
  expect(within(section('Biology')).getByText('Genetics')).toBeVisible();
  expect(within(section('Biology')).getByText('2 decks')).toBeVisible();
  expect(within(section('Languages › Spanish')).getByText('Spanish verbs')).toBeVisible();
  expect(within(section('Ungrouped')).getByText('Loose ends')).toBeVisible();
  expect(screen.queryByLabelText('Languages decks')).toBeNull();
});

test('each deck shows how many notes it has and how many are due', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  const cell = within(section('Biology'));
  expect(cell.getByText('2 notes')).toBeVisible();
  expect(cell.getByText('1 due')).toBeVisible();
  expect(cell.getByText('0 notes')).toBeVisible();
  expect(cell.getByText('Up to date')).toBeVisible();
});

test('the Decks tab shows only the signed-in user’s topics and decks', async () => {
  seedLibrary();
  topic('t-other', 'Someone else’s topic', {}, other);
  deck('d-other', 'Someone else’s deck', { topicId: 't-other' }, other);
  deck('d-other-loose', 'Someone else’s loose deck', {}, other);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.getByText('Cell Biology')).toBeVisible();
  expect(screen.queryByText('Someone else’s deck')).toBeNull();
  expect(screen.queryByText('Someone else’s loose deck')).toBeNull();
  expect(screen.queryByLabelText('Someone else’s topic decks')).toBeNull();
});

test('All notes on the Decks tab counts the user’s notes and the ones in no deck', async () => {
  seedLibrary();
  note('n-free', 'A note with no deck');
  note('n-other', 'Someone else’s note', {}, other);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(within(screen.getByRole('link', { name: /All notes/ })).getByText('4 notes · 1 ungrouped')).toBeVisible();
  await fireEvent.press(screen.getByRole('link', { name: /All notes/ }));

  expect(screen).toHavePathname('/all-notes');
});

test('the Decks tab counts notes stopped from revision, and leaves out deleted and archived notes', async () => {
  seedLibrary();
  note('n-stopped', 'Stopped', { topicId: 'd-cell', reviewData: yesterday });
  stopRevising(db, user.id, 'n-stopped');
  note('n-deleted', 'Deleted', { topicId: 'd-cell', reviewData: yesterday });
  updateDocument(db, user.id, 'n-deleted', { _deleted: true });
  note('n-archived', 'Archived', { topicId: 'd-cell', isArchived: true, reviewData: yesterday });
  note('n-loose-stopped', 'Loose and stopped', { reviewData: yesterday });
  stopRevising(db, user.id, 'n-loose-stopped');
  note('n-loose-deleted', 'Loose and deleted', { reviewData: yesterday });
  updateDocument(db, user.id, 'n-loose-deleted', { _deleted: true });
  note('n-loose-archived', 'Loose and archived', { isArchived: true, reviewData: yesterday });
  await renderRouter('./src/app', { initialUrl: '/decks' });

  const biology = within(section('Biology'));
  expect(biology.getByText('3 notes')).toBeVisible();
  expect(biology.getByText('1 due')).toBeVisible();
  expect(within(screen.getByRole('link', { name: /All notes/ })).getByText('5 notes · 1 ungrouped')).toBeVisible();
});

test('a note whose deck was deleted counts as ungrouped', async () => {
  seedLibrary();
  deck('d-gone', 'Deleted elsewhere');
  updateDocument(db, user.id, 'd-gone', { _deleted: true });
  note('n-orphan', 'Orphan', { topicId: 'd-gone' });
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(within(screen.getByRole('link', { name: /All notes/ })).getByText('4 notes · 1 ungrouped')).toBeVisible();
});

test('a note with no title shows as Untitled note in its deck', async () => {
  deck('d-cell', 'Cell Biology');
  note('n-untitled', '', { topicId: 'd-cell', content: 'Just a thought' });
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });

  expect(within(screen.getByRole('link', { name: 'Untitled note' })).getByText('Untitled note')).toBeVisible();
});

test('a note in a deck opens on its own screen', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });

  await fireEvent.press(screen.getByRole('link', { name: 'Mitochondria' }));

  expect(screen).toHavePathname('/note/n-mito');
});

test('on a phone a deck opens to its notes, and back returns to the list', async () => {
  seedLibrary();
  note('n-other', 'Someone else’s note', { topicId: 'd-cell' }, other);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByText('Cell Biology'));

  expect(screen).toHavePathname('/deck/d-cell');
  expect(screen.getByRole('header', { name: 'Cell Biology' })).toBeVisible();
  expect(screen.getByText('Biology')).toBeVisible();
  expect(screen.getByText('Mitochondria')).toBeVisible();
  expect(screen.getByText('Two membranes; the inner one folds into cristae')).toBeVisible();
  expect(within(screen.getByLabelText('Mitochondria')).getByText('Due today')).toBeVisible();
  expect(screen.getByText('Ribosomes')).toBeVisible();
  expect(within(screen.getByLabelText('Ribosomes')).getByText('In 2 days')).toBeVisible();
  expect(screen.queryByText('Ser and estar')).toBeNull();
  expect(screen.queryByText('Someone else’s note')).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Decks' })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Back to decks' }));

  expect(screen).toHavePathname('/decks');
});

test('a deck with many notes draws only its first rows, and scrolling to the end shows the last', async () => {
  const count = 1200;
  const title = (n: number) => `Note ${String(n).padStart(4, '0')}`;
  deck('d-big', 'Big deck');
  db.transaction((tx) => {
    for (let n = 1; n <= count; n++) {
      createDocument(tx, { id: `n-${n}`, userId: user.id, contentType: 'note', title: title(n), content: '', topicId: 'd-big' });
    }
  });
  await renderRouter('./src/app', { initialUrl: '/deck/d-big' });

  expect(screen.getByRole('header', { name: 'Big deck' })).toBeVisible();
  expect(within(screen.getByLabelText('Notes')).getByText(String(count))).toBeVisible();
  expect(screen.getByRole('link', { name: title(1) })).toBeVisible();
  expect(screen.getAllByRole('link').length).toBeLessThan(count);
  expect(screen.queryByRole('link', { name: title(count) })).toBeNull();

  await scrollToEnd(screen.getByTestId('deck-notes'), count);

  expect(await screen.findByRole('link', { name: title(count) })).toBeVisible();
});

test('a deck shows its note, due and exercise counts', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });

  expect(within(screen.getByLabelText('Notes')).getByText('2')).toBeVisible();
  expect(within(screen.getByLabelText('Due today')).getByText('1')).toBeVisible();
  expect(within(screen.getByLabelText('Exercises')).getByText('2')).toBeVisible();
});

function seedMixedDeck(fields: Record<string, unknown> = {}) {
  jest.setSystemTime(new Date(2026, 2, 3, 8));
  const at = (day: number, hour: number) => ({ nextReviewDate: new Date(2026, 2, day, hour).toISOString() });
  deck('d-mix', 'Mixed', fields);
  note('n-never', 'A never revised', { topicId: 'd-mix', flashcard: { front: '', back: '' } });
  note('n-stopped', 'B stopped', { topicId: 'd-mix', reviewData: {} });
  note('n-later', 'C next week', { topicId: 'd-mix', reviewData: at(10, 9), cloze: { text: '{{ATP}}' } });
  note('n-tonight', 'D tonight', { topicId: 'd-mix', reviewData: at(3, 23) });
  note('n-overdue', 'E overdue', { topicId: 'd-mix', reviewData: at(1, 9), flashcard: { front: 'Q', back: '' } });
}

const deckNotes = () => screen.queryAllByRole('link').map((row) => row.props.accessibilityLabel);

test('a deck lists its notes soonest review first, and those with none after them by title', async () => {
  seedMixedDeck();
  await signedIn();
  await renderRouter('./src/app', { initialUrl: '/deck/d-mix' });

  expect(deckNotes()).toEqual(['E overdue', 'D tonight', 'C next week', 'A never revised', 'B stopped']);
});

test('a deck’s filters show its notes due, with cards and without', async () => {
  seedMixedDeck();
  await signedIn();
  await renderRouter('./src/app', { initialUrl: '/deck/d-mix' });
  expect(screen.getByRole('button', { name: 'All · 5' })).toBeSelected();

  await fireEvent.press(screen.getByRole('button', { name: 'Due · 2' }));
  expect(screen.getByRole('button', { name: 'Due · 2' })).toBeSelected();
  expect(deckNotes()).toEqual(['E overdue', 'D tonight']);
  await fireEvent.press(screen.getByRole('button', { name: 'Has cards · 2' }));
  expect(deckNotes()).toEqual(['E overdue', 'C next week']);
  expect(within(screen.getByLabelText('Exercises')).getByText('2')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'No cards · 3' }));
  expect(deckNotes()).toEqual(['D tonight', 'A never revised', 'B stopped']);
  expect(screen.queryByText('Flashcard')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'All · 5' }));
  expect(deckNotes()).toHaveLength(5);
});

test('a deck’s filter that shows nothing says why, and a deck with no notes has no filters', async () => {
  deck('d-one', 'One note');
  note('n-one', 'Only note', { topicId: 'd-one' });
  deck('d-none', 'No notes');
  await renderRouter('./src/app', { initialUrl: '/deck/d-one' });

  await fireEvent.press(screen.getByRole('button', { name: 'Due · 0' }));
  expect(screen.getByText('No notes are due today.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Has cards · 0' }));
  expect(screen.getByText('No notes have a card yet.')).toBeVisible();
  updateDocument(db, user.id, 'n-one', { cloze: { text: '{{ATP}}' } });
  await act(async () => contentChanged());
  await fireEvent.press(screen.getByRole('button', { name: 'No cards · 0' }));
  expect(screen.getByText('Every note has a card.')).toBeVisible();
  await screen.unmount();

  await renderRouter('./src/app', { initialUrl: '/deck/d-none' });
  expect(screen.getByText('No notes in this deck yet.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^All ·/ })).toBeNull();
});

test('an archived deck has no notes due to filter', async () => {
  seedMixedDeck({ isArchived: true });
  await signedIn();
  await renderRouter('./src/app', { initialUrl: '/deck/d-mix' });

  expect(screen.getByRole('button', { name: 'Due · 0' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Has cards · 2' })).toBeVisible();
});

test('a deck’s Note button opens capture, and its Revise button opens Revise', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });

  await fireEvent.press(screen.getByRole('button', { name: 'Note' }));
  expect(screen).toHavePathname('/capture');
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Revise 1 due' }));
  expect(screen).toHavePathname('/revise');
});

test.each([
  ['a phone', 390, 844],
  ['a tablet', 1194, 834],
])('on %s, a deck’s Note button opens a new note in that deck, which can still be changed', async (_device, width, height) => {
  setWindowSize(width, height);
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: width < 1000 ? '/deck/d-cell' : '/decks?deck=d-cell' });

  await fireEvent.press(screen.getByRole('button', { name: 'Note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Deck: Cell Biology' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Genetics' }));

  expect(screen.getByRole('button', { name: 'Deck: Genetics' })).toBeVisible();
});

test('an archived deck’s Note button opens a new note in that deck', async () => {
  deck('d-old', 'Old deck', { isArchived: true });
  await renderRouter('./src/app', { initialUrl: '/deck/d-old' });

  await fireEvent.press(screen.getByRole('button', { name: 'Note' }));

  expect(screen.getByRole('button', { name: 'Deck: Old deck' })).toBeVisible();
});

test('a link to a deck that is not the user’s shows no notes', async () => {
  deck('d-other', 'Someone else’s deck', {}, other);
  note('n-other', 'Someone else’s note', { topicId: 'd-other' }, other);
  await renderRouter('./src/app', { initialUrl: '/deck/d-other' });

  expect(screen.getByText('This deck isn’t on this phone.')).toBeVisible();
  expect(screen.queryByText('Someone else’s deck')).toBeNull();
  expect(screen.queryByText('Someone else’s note')).toBeNull();
});

test('on a tablet the deck list and the chosen deck’s notes show side by side', async () => {
  setWindowSize(1194, 834);
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.getByText('Pick a deck to see its notes.')).toBeVisible();
  await fireEvent.press(screen.getByText('Cell Biology'));

  expect(screen).toHavePathname('/decks');
  expect(screen.getByRole('header', { name: 'Decks' })).toBeVisible();
  expect(screen.getByText('Spanish verbs')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Cell Biology' })).toBeVisible();
  expect(screen.getByText('Mitochondria')).toBeVisible();
  expect(screen.queryByText('Pick a deck to see its notes.')).toBeNull();

  await fireEvent.press(screen.getByText('Spanish verbs'));

  expect(screen.getByRole('header', { name: 'Spanish verbs' })).toBeVisible();
  expect(screen.getByText('Ser and estar')).toBeVisible();
  expect(screen.queryByText('Mitochondria')).toBeNull();
});

test('on a tablet the chosen deck is still open after visiting another tab', async () => {
  setWindowSize(1194, 834);
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await fireEvent.press(screen.getByText('Cell Biology'));

  await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'Decks' }));

  expect(screen.getByRole('header', { name: 'Cell Biology' })).toBeVisible();
  expect(screen.getByText('Mitochondria')).toBeVisible();
});

test('creating a deck stores its name, description and colour, opens it and lists it under Ungrouped', async () => {
  const router = await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'New deck' }));
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Organic Chemistry');
  await fireEvent.changeText(screen.getByLabelText('Description (optional)'), 'Carbon, mostly');
  await fireEvent.press(screen.getByRole('radio', { name: 'Blue' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Create' }));

  expect(screen.getByRole('header', { name: 'Organic Chemistry' })).toBeVisible();
  const [, id] = router.getPathname().match(/^\/deck\/(.+)$/) ?? [];
  expect(getDocument(db, user.id, id)).toMatchObject({
    contentType: 'deck',
    title: 'Organic Chemistry',
    description: 'Carbon, mostly',
    customization: { color: '#7FA7D9' },
  });

  await fireEvent.press(screen.getByRole('button', { name: 'Back to decks' }));
  expect(within(section('Ungrouped')).getByText('Organic Chemistry')).toBeVisible();
});

test('a new deck can go in a new topic, created from the topic picker', async () => {
  topic('t-bio', 'Biology');
  const router = await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'New deck' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Organic Chemistry');
  await fireEvent.press(screen.getByRole('button', { name: 'Topic: No topic' }));
  await fireEvent.changeText(screen.getByLabelText('Search topics'), 'Chemistry');
  await fireEvent.press(screen.getByRole('button', { name: 'New topic “Chemistry”' }));
  expect(screen.getByRole('radio', { name: 'Chemistry' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Use Chemistry' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Create' }));

  const chemistry = topics(db, user.id).find((t) => t.title === 'Chemistry');
  expect(chemistry).toBeDefined();
  const [, id] = router.getPathname().match(/^\/deck\/(.+)$/) ?? [];
  expect(getDocument(db, user.id, id)?.topicId).toBe(chemistry?.id);

  await fireEvent.press(screen.getByRole('button', { name: 'Back to decks' }));
  expect(within(section('Chemistry')).getByText('Organic Chemistry')).toBeVisible();
});

test('the topic picker filters the user’s topics, shows nested ones by path and hides other users’ topics', async () => {
  seedLibrary();
  topic('t-other', 'Spanish for someone else', {}, other);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'New deck' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Topic: No topic' }));

  expect(screen.getByRole('radio', { name: 'No topic' })).toBeChecked();
  expect(screen.getByText('Languages › Spanish · 1 deck')).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Search topics'), 'span');

  expect(screen.getByRole('radio', { name: 'Spanish' })).toBeVisible();
  expect(screen.queryByRole('radio', { name: 'Biology' })).toBeNull();
  expect(screen.queryByRole('radio', { name: 'Spanish for someone else' })).toBeNull();
});

test('choosing a deck’s colour keeps its other fields and shows on the list at once', async () => {
  seedLibrary();
  const before = deck('d-web', 'From the web', {
    description: 'Made on the web',
    customization: { icon: 'flask' },
    fieldFromANewerWebApp: { nested: [1, 2] },
  });
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'Options for From the web' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Green' }));

  expect(screen.getByRole('radio', { name: 'Green' })).toBeChecked();
  expect(getDocument(db, user.id, 'd-web')).toMatchObject({
    ...before,
    customization: { icon: 'flask', color: '#9CC3A3' },
    updatedAt: expect.any(Number),
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Close deck options' }));
  expect(within(section('Ungrouped')).getByLabelText('From the web, Green')).toBeVisible();
});

test('renaming a deck shows the new name on the list at once', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Rename deck' }));
  await fireEvent.changeText(screen.getByLabelText('Deck name'), 'Heredity');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

  expect(within(section('Biology')).getByText('Heredity')).toBeVisible();
  expect(screen.queryByText('Genetics')).toBeNull();
  expect(getDocument(db, user.id, 'd-gen')?.title).toBe('Heredity');
});

describe.each(['ios', 'android'] as const)('with the keyboard open on %s', (os) => {
  // Jest lays nothing out, so the test says the panel fills the screen.
  const laidOut = (field: ReturnType<typeof screen.getByLabelText>) => {
    let panel = field.parent;
    while (panel && !panel.props.onLayout) panel = panel.parent;
    return panel!;
  };
  const openKeyboard = (field: ReturnType<typeof screen.getByLabelText>) =>
    act(async () => {
      laidOut(field).props.onLayout({ persist() {}, nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } } });
      showKeyboard('field');
    });
  const spaceBelow = (field: ReturnType<typeof screen.getByLabelText>) => StyleSheet.flatten(laidOut(field).props.style).paddingBottom;

  beforeEach(() => jest.replaceProperty(Platform, 'OS', os));
  afterEach(() => act(async () => hideKeyboard()));

  test('Rename deck’s field and buttons sit above it', async () => {
    seedLibrary();
    await renderRouter('./src/app', { initialUrl: '/decks' });
    await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Rename deck' }));

    await openKeyboard(screen.getByLabelText('Deck name'));

    expect(spaceBelow(screen.getByLabelText('Deck name'))).toBe(336);
  });

  test('the topic picker’s button sits above it', async () => {
    seedLibrary();
    await renderRouter('./src/app', { initialUrl: '/decks' });
    await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Move to topic: Biology' }));

    await openKeyboard(screen.getByLabelText('Search topics'));

    expect(spaceBelow(screen.getByLabelText('Search topics'))).toBe(336);
  });
});

test('moving a deck to a nested topic moves it between sections at once', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Move to topic: Biology' }));
  expect(screen.getByRole('button', { name: 'Already in Biology' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('radio', { name: 'Spanish' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Move to Languages › Spanish' }));

  expect(getDocument(db, user.id, 'd-gen')?.topicId).toBe('t-es');
  expect(within(section('Languages › Spanish')).getByText('Genetics')).toBeVisible();
  expect(within(section('Biology')).queryByText('Genetics')).toBeNull();
});

test('moving a deck to no topic lists it under Ungrouped', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Move to topic: Biology' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'No topic' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Move to no topic' }));

  expect(getDocument(db, user.id, 'd-gen')?.topicId).toBeNull();
  expect(within(section('Ungrouped')).getByText('Genetics')).toBeVisible();
});

test('deleting a deck removes it from the list and, unless asked otherwise, leaves its notes with no deck', async () => {
  seedLibrary();
  note('n-archived', 'Archived cell note', { topicId: 'd-cell', isArchived: true });
  note('n-other', 'Someone else’s note', { topicId: 'd-cell' }, other);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'Options for Cell Biology' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck…' }));
  expect(screen.getByRole('header', { name: 'Delete “Cell Biology”?' })).toBeVisible();
  expect(screen.getByText('What happens to its 2 notes?')).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Keep them' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));

  expect(screen.queryByText('Cell Biology')).toBeNull();
  expect(getDocument(db, user.id, 'd-cell')).toBeUndefined();
  expect(getDocument(db, user.id, 'n-mito')).toMatchObject({ topicId: null, reviewData: yesterday });
  expect(getDocument(db, user.id, 'n-ribo')?.topicId).toBeNull();
  expect(getDocument(db, user.id, 'n-archived')?.topicId).toBeNull();
  expect(getDocument(db, user.id, 'n-ser')?.topicId).toBe('d-verbs');
  expect(getDocument(db, other, 'n-other')?.topicId).toBe('d-cell');
});

async function askToDelete(name: string) {
  await fireEvent.press(screen.getByRole('button', { name: `Options for ${name}` }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck…' }));
}

test('a deck can be deleted with its notes, but for the archived ones', async () => {
  seedLibrary();
  note('n-archived', 'Archived cell note', { topicId: 'd-cell', isArchived: true });
  note('n-other', 'Someone else’s note', { topicId: 'd-cell' }, other);
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await askToDelete('Cell Biology');

  await fireEvent.press(screen.getByRole('radio', { name: 'Delete them too' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck and notes' }));

  expect(screen.queryByText('Cell Biology')).toBeNull();
  expect(getDocument(db, user.id, 'd-cell')).toBeUndefined();
  expect(getDocument(db, user.id, 'n-mito')).toBeUndefined();
  expect(getDocument(db, user.id, 'n-ribo')).toBeUndefined();
  expect(getDocument(db, user.id, 'n-archived')).toMatchObject({ topicId: null, isArchived: true });
  expect(getDocument(db, user.id, 'n-ser')?.topicId).toBe('d-verbs');
  expect(getDocument(db, other, 'n-other')?.topicId).toBe('d-cell');
});

test('asking to delete a deck again has its notes kept again', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await askToDelete('Cell Biology');
  await fireEvent.press(screen.getByRole('radio', { name: 'Delete them too' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck…' }));

  expect(screen.getByRole('radio', { name: 'Keep them' })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Delete deck' })).toBeVisible();
});

test('the question of deleting a deck offers archiving it instead', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await askToDelete('Cell Biology');

  await fireEvent.press(screen.getByRole('button', { name: 'Archive instead' }));

  expect(screen.queryByRole('header', { name: 'Delete “Cell Biology”?' })).toBeNull();
  expect(getDocument(db, user.id, 'd-cell')).toMatchObject({ isArchived: true });
  expect(getDocument(db, user.id, 'n-mito')?.topicId).toBe('d-cell');
});

test('archiving instead that fails says so and keeps the question open, and works on the next press', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await askToDelete('Cell Biology');
  db.run(sql`create trigger full_disk before update on content when new.id = 'd-cell' begin select raise(fail, 'database or disk is full'); end`);

  await fireEvent.press(screen.getByRole('button', { name: 'Archive instead' }));

  expect(screen.getByText('Memory Lab couldn’t archive this deck. Nothing was changed. Try again.')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Delete “Cell Biology”?' })).toBeVisible();
  expect(getDocument(db, user.id, 'd-cell')?.isArchived).not.toBe(true);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Archive instead' }));
  expect(getDocument(db, user.id, 'd-cell')).toMatchObject({ isArchived: true });
  expect(screen.queryByRole('header', { name: 'Delete “Cell Biology”?' })).toBeNull();
});

test('an archived deck is deleted without an offer to archive it', async () => {
  seedLibrary();
  updateDocument(db, user.id, 'd-cell', { isArchived: true });
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
  await askToDelete('Cell Biology');

  expect(screen.getByRole('radio', { name: 'Keep them' })).toBeChecked();
  expect(screen.queryByRole('button', { name: 'Archive instead' })).toBeNull();
});

test('a deck with no notes is deleted without asking about them', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await askToDelete('Genetics');

  expect(screen.getByText('It has no notes.')).toBeVisible();
  expect(screen.queryByRole('radio')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));

  expect(getDocument(db, user.id, 'd-gen')).toBeUndefined();
});

test('a deletion that fails part-way says so and changes nothing, and works on the next press', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });
  await askToDelete('Cell Biology');
  await fireEvent.press(screen.getByRole('radio', { name: 'Delete them too' }));
  db.run(sql`create trigger full_disk before update on content when new.id = 'n-ribo' begin select raise(fail, 'database or disk is full'); end`);

  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck and notes' }));

  expect(screen.getByText('Memory Lab couldn’t delete this deck. Nothing was changed. Try again.')).toBeVisible();
  expect(getDocument(db, user.id, 'd-cell')).toBeDefined();
  expect(getDocument(db, user.id, 'n-mito')?.topicId).toBe('d-cell');
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck and notes' }));
  expect(getDocument(db, user.id, 'd-cell')).toBeUndefined();
});

test('cancelling a deck’s deletion keeps it', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'Options for Cell Biology' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck…' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Close deck options' }));

  expect(screen.getByText('Cell Biology')).toBeVisible();
  expect(getDocument(db, user.id, 'd-cell')).toBeDefined();
});

test('on a phone, deleting a deck from its own screen returns to the list without it', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByText('Cell Biology'));
  await fireEvent.press(screen.getByRole('button', { name: 'Deck options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck…' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));

  expect(screen).toHavePathname('/decks');
  expect(screen.queryByText('Cell Biology')).toBeNull();
  expect(screen.getByText('Genetics')).toBeVisible();
});

test('on a phone, a deck renamed on its own screen shows the new name back on the list', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByText('Genetics'));
  await fireEvent.press(screen.getByRole('button', { name: 'Deck options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Rename deck' }));
  await fireEvent.changeText(screen.getByLabelText('Deck name'), 'Heredity');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

  expect(screen.getByRole('header', { name: 'Heredity' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to decks' }));
  expect(within(section('Biology')).getByText('Heredity')).toBeVisible();
});

test('on a tablet, deleting the open deck empties the notes pane', async () => {
  setWindowSize(1194, 834);
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByText('Cell Biology'));
  await fireEvent.press(screen.getByRole('button', { name: 'Deck options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck…' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));

  expect(screen.queryByText('Cell Biology')).toBeNull();
  expect(screen.queryByText('Mitochondria')).toBeNull();
  expect(screen.getByText('Pick a deck to see its notes.')).toBeVisible();
});

test('on a tablet, a new deck opens beside the list', async () => {
  setWindowSize(1194, 834);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'New deck' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Organic Chemistry');
  await fireEvent.press(screen.getByRole('button', { name: 'Create' }));

  expect(screen).toHavePathname('/decks');
  expect(screen.getByRole('header', { name: 'Decks' })).toBeVisible();
  expect(screen.getByRole('header', { name: 'Organic Chemistry' })).toBeVisible();
});

test('a portrait tablet, too narrow for two panes, opens a deck on its own screen', async () => {
  setWindowSize(834, 1194);
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.queryByText('Pick a deck to see its notes.')).toBeNull();
  await fireEvent.press(screen.getByText('Cell Biology'));

  expect(screen).toHavePathname('/deck/d-cell');
  expect(screen.getByText('Mitochondria')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Back to decks' }));
  expect(screen).toHavePathname('/decks');
});

test('two topics with the same name keep their decks apart', async () => {
  topic('t-bio-1', 'Biology');
  topic('t-bio-2', 'Biology');
  deck('d-one', 'First', { topicId: 't-bio-1' });
  deck('d-two', 'Second', { topicId: 't-bio-2' });
  await renderRouter('./src/app', { initialUrl: '/decks' });

  const sections = screen.getAllByLabelText('Biology decks');
  expect(sections).toHaveLength(2);
  expect(sections.map((s) => within(s).queryAllByText(/^(First|Second)$/).length)).toEqual([1, 1]);
});

test('a topic named Ungrouped is a topic, not the decks with no topic', async () => {
  topic('t-ungrouped', 'Ungrouped');
  deck('d-in', 'In the topic', { topicId: 't-ungrouped' });
  deck('d-loose', 'Loose ends');
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'Options for In the topic' }));
  expect(screen.getByRole('button', { name: 'Move to topic: Ungrouped' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Close deck options' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Options for Loose ends' }));
  expect(screen.getByRole('button', { name: 'Move to topic: No topic' })).toBeVisible();
});

test('a note due later today says it is due today, and counts as due on its deck', async () => {
  jest.setSystemTime(new Date(2026, 2, 1, 12, 0));
  // The session from beforeEach may have expired at the new time.
  await signedIn();
  deck('d-cell', 'Cell Biology');
  const at = (day: number, hour: number) => ({ nextReviewDate: new Date(2026, 2, day, hour, 0).toISOString() });
  note('n-later', 'Later', { topicId: 'd-cell', reviewData: at(1, 23) });
  note('n-tomorrow', 'Tomorrow morning', { topicId: 'd-cell', reviewData: at(2, 6) });
  note('n-two-days', 'Two days on', { topicId: 'd-cell', reviewData: at(3, 6) });
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });

  expect(within(screen.getByLabelText('Later')).getByText('Due today')).toBeVisible();
  expect(within(screen.getByLabelText('Due today')).getByText('1')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Revise 1 due' })).toBeVisible();
  expect(within(screen.getByLabelText('Tomorrow morning')).getByText('Tomorrow')).toBeVisible();
  expect(within(screen.getByLabelText('Two days on')).getByText('In 2 days')).toBeVisible();
});

test.each([
  ['the list of decks', '/decks', () => within(section('Ungrouped')).getByText('1 due')],
  ['a deck', '/deck/d-cell', () => within(screen.getByLabelText('Due today')).getByText('1')],
])('%s left open past midnight counts the notes of the new day', async (_, initialUrl, due) => {
  jest.useFakeTimers({ now: new Date(2026, 2, 1, 23, 59, 30) });
  await signedIn();
  deck('d-cell', 'Cell Biology');
  note('n-evening', 'Tomorrow evening', { topicId: 'd-cell', reviewData: { nextReviewDate: new Date(2026, 2, 2, 21).toISOString() } });
  await renderRouter('./src/app', { initialUrl });
  expect(due).toThrow();

  await act(() => jest.advanceTimersByTimeAsync(60_000));

  expect(due()).toBeVisible();
});

test('a deck counts by the day of the time zone the phone moves to', async () => {
  // Noon on 1 March in London is 9 pm in Tokyo, where 11 pm London is already 2 March.
  setTimeZone('Europe/London');
  jest.useFakeTimers({ now: new Date('2026-03-01T12:00:00.000Z') });
  await signedIn();
  deck('d-cell', 'Cell Biology');
  note('n-late', 'Late', { topicId: 'd-cell', reviewData: { nextReviewDate: '2026-03-01T23:00:00.000Z' } });
  let comeBack: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    comeBack.push(listener);
    return { remove: () => (comeBack = comeBack.filter((each) => each !== listener)) };
  });
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });
  expect(within(screen.getByLabelText('Late')).getByText('Due today')).toBeVisible();

  setTimeZone('Asia/Tokyo');
  await act(async () => comeBack.forEach((listener) => listener('active')));

  expect(within(screen.getByLabelText('Late')).getByText('Tomorrow')).toBeVisible();
  expect(within(screen.getByLabelText('Due today')).getByText('0')).toBeVisible();
});

test('archiving a deck takes it from Active to Archived, with its notes kept and not ungrouped', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.getByRole('tab', { name: 'Active' })).toBeSelected();
  await fireEvent.press(screen.getByRole('button', { name: 'Options for Cell Biology' }));
  expect(screen.getByText('Pauses its revision; notes are kept')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Archive deck/ }));

  expect(screen.queryByText('Cell Biology')).toBeNull();
  expect(within(section('Biology')).getByText('Genetics')).toBeVisible();
  expect(getDocument(db, user.id, 'd-cell')).toMatchObject({ isArchived: true, title: 'Cell Biology' });
  expect(getDocument(db, user.id, 'n-mito')?.topicId).toBe('d-cell');
  expect(within(screen.getByRole('link', { name: /All notes/ })).getByText('3 notes · 0 ungrouped')).toBeVisible();

  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));

  expect(screen.getByRole('tab', { name: 'Archived' })).toBeSelected();
  expect(within(section('Biology')).getByText('Cell Biology')).toBeVisible();
  expect(within(section('Biology')).getByText('2 notes')).toBeVisible();
  expect(within(section('Biology')).queryByText('1 due')).toBeNull();
  expect(screen.queryByText('Genetics')).toBeNull();
  expect(screen.queryByText('Spanish verbs')).toBeNull();
});

test('unarchiving a deck from the Archived list puts it back on Active', async () => {
  seedLibrary();
  updateDocument(db, user.id, 'd-gen', { isArchived: true });
  await renderRouter('./src/app', { initialUrl: '/decks' });
  expect(screen.queryByText('Genetics')).toBeNull();

  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Options for Genetics' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Unarchive deck/ }));

  expect(screen.queryByText('Genetics')).toBeNull();
  expect(screen.getByText('Decks and notes you archive will show here.')).toBeVisible();
  expect(getDocument(db, user.id, 'd-gen')?.isArchived).toBe(false);
  await fireEvent.press(screen.getByRole('tab', { name: 'Active' }));
  expect(within(section('Biology')).getByText('Genetics')).toBeVisible();
});

test('an archived deck opens from the Archived list to its notes, with no revision', async () => {
  seedLibrary();
  updateDocument(db, user.id, 'd-cell', { isArchived: true });
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
  await fireEvent.press(screen.getByText('Cell Biology'));

  expect(screen).toHavePathname('/deck/d-cell');
  expect(screen.getByText('Biology · Archived')).toBeVisible();
  expect(screen.getByText('Mitochondria')).toBeVisible();
  expect(within(screen.getByLabelText('Mitochondria')).queryByText('Due today')).toBeNull();
  expect(within(screen.getByLabelText('Due today')).getByText('0')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Revise/ })).toBeNull();
});

test('a deck archived from its own screen stays open without revision, and unarchiving brings revision back', async () => {
  seedLibrary();
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });

  await fireEvent.press(screen.getByRole('button', { name: 'Deck options' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Archive deck/ }));

  expect(screen.getByRole('header', { name: 'Cell Biology' })).toBeVisible();
  expect(screen.getByText('Biology · Archived')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Revise/ })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Deck options' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Unarchive deck/ }));

  expect(screen.queryByText('Biology · Archived')).toBeNull();
  expect(screen.getByRole('button', { name: 'Revise 1 due' })).toBeVisible();
  expect(getDocument(db, user.id, 'd-cell')?.isArchived).toBe(false);
});

test('on a tablet the Archived list opens an archived deck beside it', async () => {
  setWindowSize(1194, 834);
  seedLibrary();
  updateDocument(db, user.id, 'd-verbs', { isArchived: true });
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.queryByText('Spanish verbs')).toBeNull();
  await fireEvent.press(screen.getByRole('tab', { name: 'Archived' }));
  const row = screen.getByRole('button', { name: 'Spanish verbs' });
  expect(within(row).getByText('1 note')).toBeVisible();
  expect(row).toHaveAccessibilityValue({ text: '1 note' });
  await fireEvent.press(screen.getByText('Spanish verbs'));

  expect(screen).toHavePathname('/decks');
  expect(screen.getByRole('header', { name: 'Spanish verbs' })).toBeVisible();
  expect(screen.getByText('Ser and estar')).toBeVisible();
});
