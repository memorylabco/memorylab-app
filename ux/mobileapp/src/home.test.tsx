import { act, fireEvent, renderRouter, screen, within } from './test/router';

import { createDocument, stopRevising, updateDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { user } from './test/fakes';
import { signedIn } from './test/signedIn';

// A Tuesday morning in the test's time zone.
const now = new Date(2026, 10, 17, 9, 0);
const day = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(now.getTime() - days * day).toISOString();
const daysAhead = (days: number) => daysAgo(-days);

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now });
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.useRealTimers();
});

function reviewData(nextReviewDate: string) {
  return {
    easeFactor: 2.3,
    interval: 4,
    repetitions: 3,
    nextReviewDate,
    lastReviewDate: daysAgo(5),
    createdAt: daysAgo(30),
    updatedAt: daysAgo(5),
  };
}

function topic(id: string, title: string, fields: Record<string, unknown> = {}) {
  return createDocument(db, { id, userId: user.id, contentType: 'topic', title, ...fields });
}

function deck(id: string, title: string, fields: Record<string, unknown> = {}, userId = user.id) {
  return createDocument(db, { id, userId, contentType: 'deck', title, ...fields });
}

function note(id: string, fields: Record<string, unknown> = {}, userId = user.id) {
  return createDocument(db, {
    id,
    userId,
    contentType: 'note',
    title: id,
    content: '',
    reviewData: reviewData(daysAgo(1)),
    ...fields,
  });
}

const openHome = () => renderRouter('./src/app', { initialUrl: '/' });

// A session saved at the default time would have expired by a later one.
async function setClock(time: Date) {
  jest.setSystemTime(time);
  await signedIn();
}
const todaysRevision = () => screen.getByLabelText(/^Today’s revision/);

test('Home greets the user with the date and how many notes are due across how many decks', async () => {
  topic('t-lang', 'Languages');
  topic('t-es', 'Spanish', { parentId: 't-lang' });
  deck('cells', 'Cell Biology', { customization: { color: '#7FA7D9' } });
  deck('verbs', 'Spanish verbs', { topicId: 't-es' });
  note('a', { topicId: 'cells' });
  note('b', { topicId: 'cells' });
  note('c', { topicId: 'verbs' });
  note('loose');
  note('later', { topicId: 'cells', reviewData: reviewData(daysAhead(2)) });

  await openHome();

  expect(screen.getByText('Tuesday, 17 November')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Good morning' })).toBeVisible();
  expect(within(todaysRevision()).getByText('4')).toBeVisible();
  expect(within(todaysRevision()).getByText('notes due')).toBeVisible();
  expect(within(todaysRevision()).getByText('3 decks')).toBeVisible();
});

test('with no notes, Home asks for a first note and opens where + does', async () => {
  deck('cells', 'Cell Biology');

  await openHome();

  const revision = screen.getByLabelText('Today’s revision');
  expect(within(revision).getByText('Write your first note')).toBeVisible();
  expect(within(revision).queryByText('notes due')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Start revision' })).toBeNull();
  await fireEvent.press(within(revision).getByRole('button', { name: 'Write a note' }));

  expect(screen).toHavePathname('/study-ai');
});

test.each([
  ['00:30', 'Good morning'],
  ['11:59', 'Good morning'],
  ['12:00', 'Good afternoon'],
  ['17:59', 'Good afternoon'],
  ['18:00', 'Good evening'],
  ['23:59', 'Good evening'],
])('at %s Home says %s', async (time, greeting) => {
  const [hours, minutes] = time.split(':').map(Number);
  await setClock(new Date(2026, 10, 17, hours, minutes));

  await openHome();

  expect(screen.getByRole('header', { name: greeting })).toBeVisible();
});

test('Home writes the date as weekday, day and month', async () => {
  await setClock(new Date(2027, 0, 1, 9, 0));

  await openHome();

  expect(screen.getByText('Friday, 1 January')).toBeVisible();
});

test('Home counts what the Revise picker offers, past the session limit', async () => {
  createDocument(db, { id: 'settings', userId: user.id, contentType: 'settings', revisionNotesCount: 2 });
  deck('cells', 'Cell Biology');
  deck('verbs', 'Spanish verbs');
  note('a', { topicId: 'cells' });
  note('b', { topicId: 'cells' });
  note('c', { topicId: 'verbs' });
  note('d', { topicId: 'gone-deck' });
  note('e');

  await openHome();
  expect(within(todaysRevision()).getByText('5')).toBeVisible();
  expect(within(todaysRevision()).getByText('3 decks')).toBeVisible();
  expect(within(screen.getByRole('link', { name: /^Cell Biology/ })).getByText('2 due')).toBeVisible();
  expect(within(screen.getByRole('link', { name: /^Spanish verbs/ })).getByText('1 due')).toBeVisible();

  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  expect(screen.getByText(/^5 notes are due across 3 decks\./)).toBeVisible();
  expect(within(screen.getByRole('checkbox', { name: 'Cell Biology' })).getByText('2 due')).toBeVisible();
  expect(within(screen.getByRole('checkbox', { name: 'Spanish verbs' })).getByText('1 due')).toBeVisible();
});

test('Home leaves out another account\'s notes and deleted or archived notes', async () => {
  deck('cells', 'Cell Biology');
  deck('cells', 'Cell Biology', {}, 'someone-else');
  deck('theirs', 'Their deck', {}, 'someone-else');
  note('Mine', { topicId: 'cells' });
  note('Theirs', { topicId: 'cells' }, 'someone-else');
  note('Their loose note', {}, 'someone-else');
  note('Their deck note', { topicId: 'theirs' }, 'someone-else');
  note('Deleted', { topicId: 'cells' });
  updateDocument(db, user.id, 'Deleted', { _deleted: true });
  note('Archived', { topicId: 'cells', isArchived: true });

  await openHome();

  expect(within(todaysRevision()).getByText('1')).toBeVisible();
  expect(within(todaysRevision()).getByText('note due')).toBeVisible();
  expect(within(todaysRevision()).getByText('1 deck')).toBeVisible();
  const cells = screen.getByRole('link', { name: /^Cell Biology/ });
  expect(within(cells).getByText('1 note')).toBeVisible();
  expect(within(cells).getByText('1 due')).toBeVisible();
  expect(screen.queryByRole('link', { name: /^Their deck/ })).toBeNull();
});

test('a deck on Home counts its notes stopped from revision, which are not due', async () => {
  deck('cells', 'Cell Biology');
  note('Due', { topicId: 'cells' });
  note('Stopped', { topicId: 'cells' });
  stopRevising(db, user.id, 'Stopped');

  await openHome();

  const cells = screen.getByRole('link', { name: /^Cell Biology/ });
  expect(within(cells).getByText('2 notes')).toBeVisible();
  expect(within(cells).getByText('1 due')).toBeVisible();
});

test('Home leaves out an archived deck and the notes due in it', async () => {
  deck('cells', 'Cell Biology');
  deck('old', 'Old course', { isArchived: true });
  note('Mine', { topicId: 'cells' });
  note('Paused', { topicId: 'old' });
  note('Also paused', { topicId: 'old' });

  await openHome();

  expect(within(todaysRevision()).getByText('1')).toBeVisible();
  expect(within(todaysRevision()).getByText('note due')).toBeVisible();
  expect(within(todaysRevision()).getByText('1 deck')).toBeVisible();
  expect(screen.getByRole('link', { name: /^Cell Biology/ })).toBeVisible();
  expect(screen.queryByRole('link', { name: /^Old course/ })).toBeNull();
});

test('Your decks shows each deck\'s colour, notes, topic path and due count, most due first', async () => {
  topic('t-bio', 'Biology');
  topic('t-lang', 'Languages');
  topic('t-es', 'Spanish', { parentId: 't-lang' });
  deck('cells', 'Cell Biology', { topicId: 't-bio', customization: { color: '#FBA73B' } });
  deck('verbs', 'Spanish verbs', { topicId: 't-es', customization: { color: '#7FA7D9' } });
  deck('design', 'System Design');
  deck('quiet', 'Nothing due');
  note('c1', { topicId: 'cells' });
  note('v1', { topicId: 'verbs' });
  note('v2', { topicId: 'verbs' });
  note('v3', { topicId: 'verbs', reviewData: reviewData(daysAhead(3)) });
  note('s1', { topicId: 'design' });
  note('q1', { topicId: 'quiet', reviewData: reviewData(daysAhead(3)) });

  await openHome();

  const rows = within(screen.getByLabelText('Your decks')).getAllByRole('link');
  expect(rows.map((row) => row.props.accessibilityLabel)).toEqual([
    'Spanish verbs, 3 notes, Languages › Spanish, 2 due',
    'Cell Biology, 1 note, Biology, 1 due',
    'System Design, 1 note, 1 due',
  ]);
  expect(within(rows[0]).getByText('3 notes · Languages › Spanish')).toBeVisible();
  expect(within(rows[0]).getByTestId('deck-colour')).toHaveStyle({ backgroundColor: '#7FA7D9' });
  expect(within(rows[1]).getByTestId('deck-colour')).toHaveStyle({ backgroundColor: '#FBA73B' });
});

test('a deck row opens that deck', async () => {
  deck('cells', 'Cell Biology');
  note('a', { topicId: 'cells' });

  await openHome();
  await fireEvent.press(screen.getByRole('link', { name: /^Cell Biology/ }));

  expect(screen).toHavePathname('/deck/cells');
});

test('See all opens the Decks tab', async () => {
  deck('cells', 'Cell Biology');

  await openHome();
  await fireEvent.press(screen.getByRole('link', { name: 'See all' }));

  expect(screen).toHavePathname('/decks');
  expect(screen.getByRole('tab', { name: 'Decks' })).toBeSelected();
});

test('the search button opens search', async () => {
  await openHome();
  await fireEvent.press(screen.getByRole('button', { name: 'Search notes and decks' }));

  expect(screen).toHavePathname('/search');
});

test('Start revision opens the deck picker with every deck ticked', async () => {
  deck('cells', 'Cell Biology');
  deck('verbs', 'Spanish verbs');
  note('a', { topicId: 'cells' });
  note('b', { topicId: 'verbs' });

  await openHome();
  await fireEvent.press(screen.getByRole('button', { name: 'Start revision' }));

  expect(screen).toHavePathname('/revise');
  expect(screen.getByRole('header', { name: 'What to revise?' })).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Cell Biology' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Spanish verbs' })).toBeChecked();
});

test('after a revision, Home shows fewer notes due', async () => {
  deck('cells', 'Cell Biology');
  deck('verbs', 'Spanish verbs');
  note('a', { topicId: 'cells' });
  note('b', { topicId: 'verbs' });

  await openHome();
  expect(within(todaysRevision()).getByText('2')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Start revision' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Spanish verbs' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));

  expect(within(todaysRevision()).getByText('1')).toBeVisible();
  expect(within(todaysRevision()).getByText('note due')).toBeVisible();
  expect(within(screen.getByRole('link', { name: /^Cell Biology/ })).queryByText(/due$/)).toBeNull();
  expect(within(screen.getByRole('link', { name: /^Spanish verbs/ })).getByText('1 due')).toBeVisible();
});

function reviewDay(date: string, userId = user.id) {
  return createDocument(db, { id: `reviewDay-${userId}-${date}`, userId, contentType: 'reviewDay', date });
}

const weekDays = () => within(screen.getByLabelText('This week')).getAllByLabelText(/day/);

test('Today’s revision shows the streak, and this week from Monday to Sunday with today and the days revised', async () => {
  reviewDay('2026-11-13');
  reviewDay('2026-11-15');
  reviewDay('2026-11-16');
  reviewDay('2026-11-17', 'someone-else');

  await openHome();

  expect(within(within(todaysRevision()).getByLabelText('2-day streak')).getByText('2 days')).toBeVisible();
  const days = weekDays();
  expect(days.map((day) => day.props.accessibilityLabel)).toEqual([
    'Monday, revised',
    'Tuesday, today',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ]);
  expect(days.map((day) => within(day).getByText(/^[MTWFS]$/).props.children)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  expect(within(days[0]).getByTestId('day-dot')).toHaveStyle({ backgroundColor: '#FBA73B' });
  expect(within(days[1]).getByTestId('day-dot')).toHaveStyle({ borderColor: '#FBA73B', backgroundColor: 'transparent' });
  expect(within(days[2]).getByTestId('day-dot')).toHaveStyle({ backgroundColor: '#2E2A25' });
});

test('a review today adds today to the streak and to this week on Home', async () => {
  reviewDay('2026-11-16');
  note('a');

  await openHome();
  await fireEvent.press(screen.getByRole('button', { name: 'Start revision' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));

  expect(within(within(todaysRevision()).getByLabelText('2-day streak')).getByText('2 days')).toBeVisible();
  expect(weekDays().map((day) => day.props.accessibilityLabel).slice(0, 2)).toEqual([
    'Monday, revised',
    'Tuesday, today, revised',
  ]);
  expect(within(weekDays()[1]).getByTestId('day-dot')).toHaveStyle({ backgroundColor: '#FBA73B' });
});

test('with no review yesterday or today, Today’s revision shows no streak and this week shows no day revised', async () => {
  reviewDay('2026-11-14');
  reviewDay('2026-11-15');

  await openHome();

  expect(within(todaysRevision()).queryByLabelText(/-day streak$/)).toBeNull();
  expect(weekDays().map((day) => day.props.accessibilityLabel)).toEqual([
    'Monday',
    'Tuesday, today',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ]);
});

test('a note due later today counts from the morning, on Home, its deck and Revise, and one due tomorrow does not', async () => {
  deck('cells', 'Cell Biology');
  note('tonight', { topicId: 'cells', reviewData: reviewData(new Date(2026, 10, 17, 23, 59).toISOString()) });
  note('after-midnight', { topicId: 'cells', reviewData: reviewData(new Date(2026, 10, 18).toISOString()) });

  await openHome();

  expect(within(todaysRevision()).getByText('1')).toBeVisible();
  expect(within(screen.getByRole('link', { name: /^Cell Biology/ })).getByText('1 due')).toBeVisible();
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
  expect(screen.getByText(/^1 note is due in 1 deck\./)).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Start · 1 note/ }));
  expect(screen.getByText('tonight')).toBeVisible();
});

test('a note due tomorrow is counted within a minute of midnight while Home is open', async () => {
  await setClock(new Date(2026, 10, 17, 23, 59, 30));
  deck('cells', 'Cell Biology');
  note('tomorrow', { topicId: 'cells', reviewData: reviewData(new Date(2026, 10, 18, 21, 0).toISOString()) });

  await openHome();
  expect(within(todaysRevision()).getByText('0')).toBeVisible();

  await act(() => jest.advanceTimersByTimeAsync(60_000));

  expect(within(todaysRevision()).getByText('1')).toBeVisible();
});
