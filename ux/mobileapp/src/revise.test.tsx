import { localDate, rateNote, ratingGaps, schedulingSettings, type ContentDocument } from '@memorylab/core';
import {
  changeSettings,
  createDocument,
  documentsToPush,
  getDocument,
  storePull,
  updateDocument,
  type Database,
} from '@memorylab/storage';
import { router } from 'expo-router';
import { sql } from 'drizzle-orm';
import { AppState, Dimensions, type AppStateStatus } from 'react-native';
import { act, fireEvent, renderRouter, screen, within } from './test/router';

import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { user } from './test/fakes';
import { signedIn } from './test/signedIn';

const now = new Date('2026-03-01T09:00:00.000Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
const daysAhead = (days: number) => daysAgo(-days);

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now });
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.restoreAllMocks();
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

async function openRevise() {
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));
}

async function startSession() {
  await fireEvent.press(screen.getByRole('button', { name: /^Start/ }));
}

function setWindowSize(width: number, height: number) {
  const get = Dimensions.get;
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation((dim) => (dim === 'window' ? { width, height, scale: 2, fontScale: 1 } : get(dim)));
}

const noteTitle = (): string => screen.getByTestId('note-title').props.children;

// Notes a and b, each told by its flashcard's question while the answer is hidden.
function twoFlashcards() {
  note('a', { flashcard: { front: 'Q1', back: 'A1' } });
  note('b', { flashcard: { front: 'Q2', back: 'A2' } });
}
const askedFlashcard = () => (screen.queryByText('Q1') ? 'a' : 'b');

async function answerEveryCard() {
  const seen: string[] = [];
  while (screen.queryByRole('button', { name: 'End session' })) {
    const reveal = screen.queryByRole('button', { name: /^(Show answer|Reveal answers|Show note)$/ });
    if (reveal) await fireEvent.press(reveal);
    seen.push(noteTitle());
    await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  }
  return seen;
}

test('with nothing due the Revise tab says all caught up and what is coming up', async () => {
  const localTime = (days: number, hour: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).toISOString();
  note('tomorrow-first-thing', { reviewData: reviewData(localTime(1, 0)) });
  note('late-tomorrow', { reviewData: reviewData(localTime(1, 23)) });
  note('late-on-the-seventh-day', { reviewData: reviewData(localTime(7, 23)) });
  note('the-day-after-that', { reviewData: reviewData(localTime(8, 0)) });

  await openRevise();

  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
  expect(screen.getByText('Nothing is due right now.')).toBeVisible();
  expect(within(screen.getByLabelText('Tomorrow')).getByText('2 notes')).toBeVisible();
  expect(within(screen.getByLabelText('Next 7 days')).getByText('3 notes')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
});

test('with no notes, the Revise tab asks for a first note and opens where + does', async () => {
  deck('cells', 'Cell Biology');

  await openRevise();

  expect(screen.getByRole('header', { name: 'Write your first note' })).toBeVisible();
  expect(screen.queryByText('All caught up')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Write a note' }));

  expect(screen).toHavePathname('/study-ai');
});

test('the Revise tab starts by picking from the decks with notes due', async () => {
  createDocument(db, { id: 'bio', userId: user.id, contentType: 'topic', title: 'Biology' });
  deck('cells', 'Cell Biology', { topicId: 'bio', customization: { color: '#7FA7D9' } });
  deck('verbs', 'Spanish verbs');
  deck('empty', 'Nothing due');
  note('a', { topicId: 'cells' });
  note('b', { topicId: 'cells' });
  note('c', { topicId: 'verbs' });
  note('d');
  note('later', { topicId: 'empty', reviewData: reviewData(daysAhead(2)) });

  await openRevise();

  expect(screen.getByRole('header', { name: 'What to revise?' })).toBeVisible();
  expect(screen.getByText('4 notes are due across 3 decks. Untick a deck to skip it today; its notes stay due.')).toBeVisible();
  const cells = screen.getByRole('checkbox', { name: 'Cell Biology' });
  expect(cells).toBeChecked();
  expect(within(cells).getByText('Biology')).toBeVisible();
  expect(within(cells).getByText('2 due')).toBeVisible();
  expect(within(screen.getByRole('checkbox', { name: 'Spanish verbs' })).getByText('1 due')).toBeVisible();
  expect(within(screen.getByRole('checkbox', { name: 'Ungrouped' })).getByText('1 due')).toBeVisible();
  expect(screen.queryByRole('checkbox', { name: 'Nothing due' })).toBeNull();
  expect(screen.getByRole('button', { name: /^Start · 4 notes/ })).toBeVisible();
});

test('the picker shows a deck in a nested topic under the topic\'s path', async () => {
  createDocument(db, { id: 'languages', userId: user.id, contentType: 'topic', title: 'Languages' });
  createDocument(db, { id: 'spanish', userId: user.id, contentType: 'topic', title: 'Spanish', parentId: 'languages' });
  deck('verbs', 'Spanish verbs', { topicId: 'spanish' });
  note('ser', { topicId: 'verbs' });

  await openRevise();

  expect(within(screen.getByRole('checkbox', { name: 'Spanish verbs' })).getByText('Languages › Spanish')).toBeVisible();
});

test('a session holds only the notes from the decks left ticked', async () => {
  deck('cells', 'Cell Biology');
  deck('verbs', 'Spanish verbs');
  note('Mitochondria', { topicId: 'cells' });
  note('Ribosome', { topicId: 'cells' });
  note('Ser', { topicId: 'verbs' });
  note('Loose note');

  await openRevise();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Spanish verbs' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Ungrouped' }));

  expect(screen.getByRole('checkbox', { name: 'Spanish verbs' })).not.toBeChecked();
  expect(screen.getByRole('button', { name: /^Start · 2 notes/ })).toBeVisible();
  await startSession();
  expect(screen.getByText('Card 1 of 2')).toBeVisible();
  expect((await answerEveryCard()).sort()).toEqual(['Mitochondria', 'Ribosome']);
  expect(getDocument(db, user.id, 'Ser')?.reviewData).toEqual(reviewData(daysAgo(1)));
});

test('Revise opened from a deck starts with only that deck ticked', async () => {
  deck('cells', 'Cell Biology');
  deck('verbs', 'Spanish verbs');
  note('Mitochondria', { topicId: 'cells' });
  note('Ser', { topicId: 'verbs' });
  note('Loose note');

  await renderRouter('./src/app', { initialUrl: '/deck/cells' });
  await fireEvent.press(screen.getByRole('button', { name: 'Revise 1 due' }));

  expect(screen).toHavePathname('/revise');
  expect(screen.getByRole('checkbox', { name: 'Cell Biology' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Spanish verbs' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Ungrouped' })).not.toBeChecked();
  await startSession();
  expect(await answerEveryCard()).toEqual(['Mitochondria']);
});

test('Revise opened from the tab bar after a deck\'s Revise ticks every deck', async () => {
  deck('cells', 'Cell Biology');
  deck('verbs', 'Spanish verbs');
  note('Mitochondria', { topicId: 'cells' });
  note('Ser', { topicId: 'verbs' });

  await renderRouter('./src/app', { initialUrl: '/deck/cells' });
  await fireEvent.press(screen.getByRole('button', { name: 'Revise 1 due' }));
  await act(() => router.back());
  expect(screen).toHavePathname('/');
  await fireEvent.press(screen.getByRole('tab', { name: 'Revise' }));

  expect(screen).toHavePathname('/revise');
  expect(screen.getByRole('checkbox', { name: 'Cell Biology' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Spanish verbs' })).toBeChecked();
});

test('clearing every deck leaves nothing to start', async () => {
  deck('cells', 'Cell Biology');
  note('a', { topicId: 'cells' });

  await openRevise();
  await fireEvent.press(screen.getByRole('button', { name: 'Clear all' }));

  expect(screen.getByRole('checkbox', { name: 'Cell Biology' })).not.toBeChecked();
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
  expect(screen.getByText('Pick at least one deck')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Select all' }));
  expect(screen.getByRole('button', { name: /^Start · 1 note/ })).toBeVisible();
});

test('another account\'s notes and deleted or archived notes never come up', async () => {
  deck('cells', 'Cell Biology');
  deck('cells', 'Cell Biology', {}, 'someone-else');
  note('Mine', { topicId: 'cells' });
  note('Theirs', { topicId: 'cells' }, 'someone-else');
  note('Their loose note', {}, 'someone-else');
  note('Deleted', { topicId: 'cells' });
  updateDocument(db, user.id, 'Deleted', { _deleted: true });
  note('Archived', { topicId: 'cells', isArchived: true });

  await openRevise();

  expect(within(screen.getByRole('checkbox', { name: 'Cell Biology' })).getByText('1 due')).toBeVisible();
  expect(screen.queryByRole('checkbox', { name: 'Ungrouped' })).toBeNull();
  await startSession();
  expect(await answerEveryCard()).toEqual(['Mine']);
  expect(getDocument(db, 'someone-else', 'Theirs')?.reviewData).toEqual(reviewData(daysAgo(1)));
});

test('an archived deck\'s notes never come up, and the deck is not offered', async () => {
  deck('cells', 'Cell Biology');
  deck('old', 'Old course', { isArchived: true });
  note('Mine', { topicId: 'cells' });
  note('Paused', { topicId: 'old' });

  await openRevise();

  expect(screen.queryByRole('checkbox', { name: 'Old course' })).toBeNull();
  expect(screen.getByRole('button', { name: /^Start · 1 note/ })).toBeVisible();
  await startSession();
  expect(await answerEveryCard()).toEqual(['Mine']);
});

test('with only an archived deck\'s notes due, Revise is all caught up and counts none of them coming up', async () => {
  deck('old', 'Old course', { isArchived: true });
  note('paused-now', { topicId: 'old' });
  note('paused-tomorrow', { topicId: 'old', reviewData: reviewData(daysAhead(1)) });

  await openRevise();

  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
  expect(screen.queryByText('Coming up')).toBeNull();
});

test('cards come oldest due first, and a session holds at most the notes the settings allow', async () => {
  changeSettings(db, user.id, { revisionNotesCount: 2 });
  note('a-newest', { reviewData: reviewData(daysAgo(1)) });
  note('b-oldest', { reviewData: reviewData(daysAgo(9)) });
  note('c-middle', { reviewData: reviewData(daysAgo(4)) });

  await openRevise();

  expect(screen.getByText('Sessions hold up to 2 notes. The rest wait for your next session.')).toBeVisible();
  await startSession();
  expect(await answerEveryCard()).toEqual(['b-oldest', 'c-middle']);
});

test('the picker says the rest wait only while the ticked decks have more due than a session holds', async () => {
  changeSettings(db, user.id, { revisionNotesCount: 2 });
  deck('cells', 'Cell Biology');
  note('a', { topicId: 'cells' });
  note('b', { topicId: 'cells' });
  note('c');

  await openRevise();
  expect(screen.getByText('Sessions hold up to 2 notes. The rest wait for your next session.')).toBeVisible();

  await fireEvent.press(screen.getByRole('checkbox', { name: 'Ungrouped' }));

  expect(screen.getByText('Sessions hold up to 2 notes.')).toBeVisible();
});

test('Session complete says how many notes are still due, when the session left some', async () => {
  changeSettings(db, user.id, { revisionNotesCount: 1 });
  note('a');
  note('b');
  note('c');
  note('later', { reviewData: reviewData(daysAhead(3)) });
  note('tonight', { reviewData: reviewData(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59).toISOString()) });

  await openRevise();
  await startSession();
  await answerEveryCard();

  expect(screen.getByText('3 notes are still due.')).toBeVisible();
});

test('Session complete left open past midnight counts the new day’s notes as due', async () => {
  jest.setSystemTime(new Date(2026, 2, 1, 23, 58));
  await signedIn();
  note('a');
  note('tomorrow-evening', { reviewData: reviewData(new Date(2026, 2, 2, 21).toISOString()) });

  await openRevise();
  await startSession();
  await answerEveryCard();
  expect(screen.queryByText(/still due/)).toBeNull();
  await act(() => jest.advanceTimersByTime(3 * 60_000));

  expect(screen.getByText('1 note is still due.')).toBeVisible();
});

test('a session holds ten notes when the settings say nothing', async () => {
  for (let i = 0; i < 12; i++) note(`n${i}`);

  await openRevise();

  expect(screen.getByText('Sessions hold up to 10 notes. The rest wait for your next session.')).toBeVisible();
  expect(screen.getByRole('button', { name: /^Start · 10 notes/ })).toBeVisible();
});

test('a flashcard shows its question and hint, then its answer', async () => {
  deck('cells', 'Cell Biology');
  note('Mitochondria — structure', {
    topicId: 'cells',
    flashcard: {
      front: 'Why is the inner membrane folded into cristae?',
      back: 'To increase **surface area**.',
      hint: 'Think about what happens on that membrane.',
    },
  });

  await openRevise();
  await startSession();

  expect(screen.getByText('Flashcard')).toBeVisible();
  expect(screen.getByText('Cell Biology')).toBeVisible();
  expect(screen.getByText('Why is the inner membrane folded into cristae?')).toBeVisible();
  expect(screen.getByText('Think about what happens on that membrane.')).toBeVisible();
  expect(screen.queryByText('surface area')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Easy/ })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));

  expect(screen.getByText('surface area')).toBeVisible();
  expect(screen.getByText('Why is the inner membrane folded into cristae?')).toBeVisible();
  expect(screen.getByText('How well did you remember it?')).toBeVisible();
});

test.each([
  ['flashcard', 'Show answer', { flashcard: { front: 'Which general crossed the Alps with elephants?', back: 'He did.' } }],
  ['cloze', 'Reveal answers', { cloze: { title: '', text: '{{He}} crossed the Alps with elephants.', answers: ['He'] } }],
])('a %s keeps its note’s title, which can be the answer, until the answer shows', async (_kind, show, fields) => {
  note('Hannibal', fields);

  await openRevise();
  await startSession();

  expect(screen.queryByText(/Hannibal/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: show }));
  expect(screen.getByText('From note: Hannibal')).toBeVisible();
});

test('a cloze whose own title names a blank’s answer keeps that title until the answers show', async () => {
  note('Second Punic War', {
    cloze: { title: 'Hannibal’s march', text: '{{hannibal}} crossed the {{Alps}} with elephants.', answers: ['hannibal', 'Alps'] },
  });

  await openRevise();
  await startSession();

  expect(screen.queryByText('Hannibal’s march')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Reveal answers' }));
  expect(screen.getByText('Hannibal’s march')).toBeVisible();
});

const forgotOn = { forgotButton: true };

const daysBetween = (from: Date, to: Date) =>
  Math.round(
    (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
      (24 * 60 * 60 * 1000),
  );

test('Hard and Easy say gaps that round to the same months apart', async () => {
  const known = [30, 27, 20].reduce(
    (data, days) => rateNote(data, 'Easy', schedulingSettings(), new Date(daysAgo(days))),
    undefined as ReturnType<typeof rateNote> | undefined,
  );
  note('a', { reviewData: known });
  const { Hard, Easy } = ratingGaps(known, schedulingSettings());
  expect(Math.round(Hard / 30)).toBe(Math.round(Easy / 30));

  await renderRouter('./src/app', { initialUrl: '/revision?note=a' });
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  const gap = (rating: string) => screen.getByRole('button', { name: new RegExp(`^${rating}`) }).props.accessibilityLabel.slice(rating.length);
  expect(gap('Hard')).toMatch(/^, again in \d+ (days|weeks)$/);
  expect(gap('Hard')).not.toBe(gap('Easy'));
});

test.each(['Forgot', 'Hard', 'Easy'] as const)(
  '%s shows the gap it gives, stores the shared scheduler’s review data and keeps every other field',
  async (rating) => {
    changeSettings(db, user.id, { ...forgotOn, hardIntervalMultiplier: 0.5 });
    const stored = note('n1', {
      title: 'Mitochondria',
      content: 'Powerhouse',
      serverEtag: '"0a00"',
      flashcard: { front: 'What makes ATP?', back: 'Mitochondria' },
      fieldFromANewerWebApp: { nested: [1, null] },
    });
    const ratedAt = new Date(now.getTime() + 60_000);

    await openRevise();
    jest.setSystemTime(ratedAt);
    await startSession();
    await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
    const answer = screen.getByRole('button', { name: new RegExp(`^${rating},`) });
    const shown = Number(within(answer).getByText(/^Again in \d+ days?$/).props.children.match(/\d+/)[0]);
    await fireEvent.press(answer);

    const rated = getDocument(db, user.id, 'n1')!;
    expect(daysBetween(ratedAt, new Date(rated.reviewData.nextReviewDate))).toBe(shown);
    const { lastEdit: _, ...kept } = rated;
    expect(kept).toEqual<Partial<ContentDocument>>({
      ...stored,
      reviewData: rateNote(stored.reviewData, rating, schedulingSettings(forgotOn), ratedAt),
      updatedAt: ratedAt.getTime(),
    });
  },
);

const answers = () =>
  screen
    .getAllByRole('button')
    .map((button) => button.props.accessibilityLabel)
    .filter((label) => /^(Forgot|Hard|Easy),/.test(label))
    .map((label) => label.split(',')[0]);

test('with the Forgot setting on, Forgot comes before Hard and Easy', async () => {
  changeSettings(db, user.id, forgotOn);
  note('a');

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(answers()).toEqual(['Forgot', 'Hard', 'Easy']);
  expect(screen.getByRole('button', { name: 'Forgot, again in 1 day' })).toBeVisible();
});

test('with the Forgot setting off, there is no Forgot button', async () => {
  note('a');

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(answers()).toEqual(['Hard', 'Easy']);
  expect(screen.queryByRole('button', { name: /^Forgot/ })).toBeNull();
});

function pulledNote(id: string, fields: Record<string, unknown> = {}) {
  const doc = { id, userId: user.id, contentType: 'note', title: id, content: '', reviewData: reviewData(daysAgo(1)), ...fields };
  storePull(db, user.id, [{ ...doc, createdAt: 1000, updatedAt: 1000, _deleted: false, serverEtag: `"${id}"` }], {
    token: `pulled-${id}`,
  });
}

test('a rating leaves the note and its review document for that day both waiting to sync', async () => {
  await setLocalClock(new Date(2026, 2, 1, 9, 0));
  pulledNote('a');

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Hard,/ }));

  const waiting = documentsToPush(db, user.id);
  expect(waiting.find((doc) => doc.id === 'a')?.reviewData.fsrs).toBeDefined();
  expect(waiting.find((doc) => doc.id === 'review-a-2026-03-01')).toMatchObject({
    contentType: 'review',
    noteId: 'a',
    date: '2026-03-01',
    rating: 'Hard',
  });
});

test('a rating that fails to save says so, keeps the card with its ratings, and saves on the next tap', async () => {
  twoFlashcards();
  await openRevise();
  await startSession();
  const first = askedFlashcard();
  const due = getDocument(db, user.id, first)!.reviewData;
  db.run(sql`create trigger full_disk before update on content begin select raise(fail, 'database or disk is full'); end`);
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));

  await fireEvent.press(screen.getByRole('button', { name: /^Hard,/ }));

  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t save this review. Try again.');
  expect(screen.getByText('Card 1 of 2')).toBeVisible();
  expect(askedFlashcard()).toBe(first);
  expect(getDocument(db, user.id, first)?.reviewData).toEqual(due);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: /^Easy,/ }));

  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Card 2 of 2')).toBeVisible();
  expect(getDocument(db, user.id, `review-${first}-${localDate(now)}`)).toMatchObject({ rating: 'Easy' });
  await answerEveryCard();
  expect(screen.getByLabelText('2 easy, 0 hard')).toBeVisible();
});

test('the answer scrolls, and the buttons that show it and rate it stay out of what scrolls', async () => {
  changeSettings(db, user.id, { forgotButton: true });
  note('long', { content: 'The first of many paragraphs.' });
  await openRevise();
  await startSession();
  const scrollsWithCard = (name: string | RegExp) => {
    let around = screen.getByRole('button', { name }).parent;
    while (around && !(around.type === 'RCTScrollView' && within(around).queryByTestId('revision-card'))) around = around.parent;
    return around !== null;
  };

  expect(scrollsWithCard('More options')).toBe(true);
  expect(scrollsWithCard('Show note')).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(within(screen.getByTestId('revision-card')).getByText('The first of many paragraphs.')).toBeVisible();
  for (const rating of [/^Forgot/, /^Hard/, /^Easy/]) expect(scrollsWithCard(rating)).toBe(false);
});

test('a note rated again the same day, after another device brought it back, keeps one review document with the later rating', async () => {
  await setLocalClock(new Date(2026, 2, 1, 9, 0));
  pulledNote('a');
  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Hard,/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  updateDocument(db, user.id, 'a', { reviewData: reviewData(daysAgo(1)) });
  jest.setSystemTime(new Date(2026, 2, 1, 9, 30));

  await act(() => jest.advanceTimersByTime(60_000));
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy,/ }));

  const reviews = documentsToPush(db, user.id).filter((doc) => doc.contentType === 'review');
  expect(reviews).toEqual([expect.objectContaining({ id: 'review-a-2026-03-01', rating: 'Easy' })]);
});

const overnightNote = () =>
  note('a', {
    reviewData: { easeFactor: 2.5, interval: 3, repetitions: 2, lastReviewDate: new Date(2026, 1, 26, 9, 0).toISOString(), nextReviewDate: daysAgo(1) },
  });

const easyLabel = () => screen.getByRole('button', { name: /^Easy,/ }).props.accessibilityLabel as string;

async function answerAsShown() {
  const shown = easyLabel();
  await fireEvent.press(screen.getByRole('button', { name: shown }));
  const rated = getDocument(db, user.id, 'a')!;
  expect(`Easy, again in ${daysBetween(new Date(), new Date(rated.reviewData.nextReviewDate))} days`).toBe(shown);
}

test('an answer left showing past midnight shows the gap a rating then gives', async () => {
  await setLocalClock(new Date(2026, 2, 1, 23, 59));
  overnightNote();
  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  const shownBefore = easyLabel();

  await act(() => jest.advanceTimersByTime(2 * 60_000));

  expect(easyLabel()).not.toBe(shownBefore);
  await answerAsShown();
});

test('an answer showing when the app went to the background shows, on a later day, the gap a rating then gives', async () => {
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.push(listener);
    return { remove: () => listeners.splice(listeners.indexOf(listener), 1) };
  });
  await setLocalClock(new Date(2026, 2, 1, 23, 59));
  overnightNote();
  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  const shownBefore = easyLabel();

  jest.setSystemTime(new Date(2026, 2, 2, 0, 30));
  await act(() => listeners.forEach((listener) => listener('active')));

  expect(easyLabel()).not.toBe(shownBefore);
  await answerAsShown();
});

test('a session over notes from before FSRS writes nothing, and they stay due, until one is rated', async () => {
  pulledNote('a', { flashcard: { front: 'Q1', back: 'A1' } });
  pulledNote('b');

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  expect(screen.getByRole('button', { name: /^Easy,/ })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'End session' }));

  expect(documentsToPush(db, user.id)).toEqual([]);
  expect(getDocument(db, user.id, 'a')?.reviewData).toEqual(reviewData(daysAgo(1)));
  expect(getDocument(db, user.id, 'b')?.reviewData).toEqual(reviewData(daysAgo(1)));
  expect(screen.getByRole('button', { name: /^Start · 2 notes/ })).toBeVisible();
});

const webCloze = {
  title: 'Mitochondria — matrix',
  text: 'The matrix holds the enzymes of the {{Krebs cycle}} and its own {{DNA}}.',
  answers: ['Krebs cycle', 'DNA'],
};

test('a cloze shows its blanks, then its answers, from the shape the web stores', async () => {
  note('Mitochondria — structure', { cloze: webCloze });

  await openRevise();
  await startSession();

  expect(screen.getByText('Cloze')).toBeVisible();
  expect(screen.getByText('Mitochondria — matrix')).toBeVisible();
  expect(screen.getByLabelText('Blank 1')).toBeVisible();
  expect(screen.getByLabelText('Blank 2')).toBeVisible();
  expect(screen.queryByText('Krebs cycle')).toBeNull();
  expect(screen.queryByText(/\{\{/)).toBeNull();
  expect(screen.getByText('Recall both blanks, then reveal.')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Reveal answers' }));

  expect(screen.getByText('Krebs cycle')).toBeVisible();
  expect(screen.getByText('DNA')).toBeVisible();
  expect(screen.queryByLabelText('Blank 1')).toBeNull();
  expect(screen.getByText('Both blanks revealed.')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Hide' }));

  expect(screen.getByLabelText('Blank 1')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Easy/ })).toBeNull();
});

test('a plain note shows its title, then its content on reveal', async () => {
  note('Golgi apparatus', { content: 'Modifies and packages **proteins**.\n\n- Cis face receives vesicles\n- Trans face ships them' });

  await openRevise();
  await startSession();

  expect(screen.getByText('Note')).toBeVisible();
  expect(screen.getByRole('header', { name: 'Golgi apparatus' })).toBeVisible();
  expect(screen.queryByText('Cis face receives vesicles')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Easy/ })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(screen.getByText('proteins')).toBeVisible();
  expect(screen.getByText('Cis face receives vesicles')).toBeVisible();
  expect(screen.getByText('Trans face ships them')).toBeVisible();
  expect(screen.getByRole('button', { name: /^Easy/ })).toBeVisible();
});

test('a plain note keeps asterisks that are not emphasis', async () => {
  note('Arithmetic', { content: '2 * 3 * 4 = 24, which is *really* big, and \\*this\\* stays starred.' });

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(screen.getByText('2 * 3 * 4 = 24, which is really big, and *this* stays starred.')).toBeVisible();
  expect(screen.getByText('really')).toHaveStyle({ fontStyle: 'italic' });
});

test('an escaped asterisk inside emphasis stays in the emphasis', async () => {
  note('Escapes', { content: 'See *a \\* b* and **c \\*\\* d**.' });

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(screen.getByText('See a * b and c ** d.')).toBeVisible();
  expect(screen.getByText('a * b')).toHaveStyle({ fontStyle: 'italic' });
});

test('a note with both a flashcard and a cloze shows the flashcard and can switch to the cloze, for one review', async () => {
  const stored = note('Both', { flashcard: { front: 'What makes ATP?', back: 'Mitochondria' }, cloze: webCloze });

  await openRevise();
  await startSession();

  expect(screen.getByText('What makes ATP?')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show as cloze' }));
  expect(screen.getByLabelText('Blank 1')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Reveal answers' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Hard/ }));

  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(getDocument(db, user.id, 'Both')?.reviewData).toEqual(rateNote(stored.reviewData, 'Hard', schedulingSettings(), now));
});

test('each review records the exercise its card asked: the note as recall, or its flashcard or cloze', async () => {
  note('Plain');
  note('Card', { flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } });
  note('Blanks', { cloze: webCloze });

  await openRevise();
  await startSession();
  await answerEveryCard();

  const review = (id: string) => getDocument(db, user.id, `review-${id}-${localDate(now)}`);
  expect(review('Plain')).toMatchObject({ exercise: 'recall', connectionId: null });
  expect(review('Card')).toMatchObject({ exercise: 'flashcard', connectionId: null });
  expect(review('Blanks')).toMatchObject({ exercise: 'cloze', connectionId: null });
});

test('a card switched to another exercise records the one it was answered as', async () => {
  note('Both', { flashcard: { front: 'What makes ATP?', back: 'Mitochondria' }, cloze: webCloze });

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show as cloze' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Reveal answers' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Hard/ }));

  expect(getDocument(db, user.id, `review-Both-${localDate(now)}`)).toMatchObject({ exercise: 'cloze' });
});

test('a flashcard shown as a note can switch back to the flashcard', async () => {
  note('Both', { flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } });

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show as note' }));

  expect(screen.getByRole('header', { name: 'Both' })).toBeVisible();
  expect(screen.queryByText('This note has no cards yet.')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show as flashcard' }));

  expect(screen.getByText('What makes ATP?')).toBeVisible();
});

test('stopping revision from the card’s menu takes the note out of the session, and it comes up no more', async () => {
  twoFlashcards();

  await openRevise();
  await startSession();
  const stopped = askedFlashcard();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));

  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  expect(getDocument(db, user.id, stopped)?.reviewData).not.toHaveProperty('nextReviewDate');
  expect(documentsToPush(db, user.id).map((doc) => doc.id)).toContain(stopped);
  expect(await answerEveryCard()).not.toContain(stopped);
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
});

test('stopping revision of the last card left completes the session', async () => {
  note('a');

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));

  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(getDocument(db, user.id, 'a')?.reviewData).not.toHaveProperty('nextReviewDate');
});

test('stopping revision that fails to save says so, keeps the card in revision, and stops it on the next tap', async () => {
  twoFlashcards();
  await openRevise();
  await startSession();
  const first = askedFlashcard();
  const due = getDocument(db, user.id, first)!.reviewData;
  db.run(sql`create trigger full_disk before update on content begin select raise(fail, 'database or disk is full'); end`);
  await fireEvent.press(screen.getByRole('button', { name: 'More options' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));

  expect(screen.getByRole('alert')).toHaveTextContent('Memory Lab couldn’t stop revising this note. Try again.');
  expect(screen.getByText('Card 1 of 2')).toBeVisible();
  expect(askedFlashcard()).toBe(first);
  expect(getDocument(db, user.id, first)?.reviewData).toEqual(due);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press(screen.getByRole('button', { name: 'Stop revising' }));

  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Card 1 of 1')).toBeVisible();
  expect(askedFlashcard()).not.toBe(first);
  expect(getDocument(db, user.id, first)?.reviewData).not.toHaveProperty('nextReviewDate');
});

test('a card out of revision, opened from search, offers its ratings with no gap, and rating it leaves it out', async () => {
  const { nextReviewDate: _, ...stopped } = reviewData(daysAgo(1));
  note('stopped', { reviewData: stopped });

  await renderRouter('./src/app', { initialUrl: '/revision?note=stopped' });
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));

  expect(screen.getByRole('button', { name: 'Hard' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Easy' })).toBeVisible();
  expect(screen.queryByText(/^Again in/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Hard' }));

  expect(getDocument(db, user.id, 'stopped')?.reviewData).not.toHaveProperty('nextReviewDate');
  expect(getDocument(db, user.id, 'review-stopped-' + localDate(now))).toMatchObject({ rating: 'Hard' });
});

test('Revise picks up notes that fall due while the app is in the background', async () => {
  let onChange: ((state: AppStateStatus) => void) | undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    onChange = listener;
    return { remove: () => (onChange = undefined) };
  });
  note('a', { reviewData: reviewData(daysAhead(1)) });

  await openRevise();
  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
  jest.setSystemTime(new Date(daysAhead(2)));
  await act(() => onChange?.('active'));

  expect(screen.getByRole('header', { name: 'What to revise?' })).toBeVisible();
});

test('Revise picks up the new day’s notes when it stays open past midnight', async () => {
  jest.setSystemTime(new Date(2026, 2, 1, 23, 59, 30));
  await signedIn();
  note('a', { reviewData: reviewData(new Date(2026, 2, 2, 21).toISOString()) });

  await openRevise();
  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
  await act(() => jest.advanceTimersByTime(60_000));

  expect(screen.getByRole('header', { name: 'What to revise?' })).toBeVisible();
});

test('finishing a session shows session complete, and Done goes back to Revise', async () => {
  note('a', { flashcard: { front: 'Q1', back: 'A1' } });
  note('b', { flashcard: { front: 'Q2', back: 'A2' } });
  note('tomorrow', { reviewData: reviewData(daysAhead(1)) });

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Hard/ }));

  expect(screen.getByRole('header', { name: 'Session complete' })).toBeVisible();
  expect(within(screen.getByLabelText('Reviewed')).getByText('2')).toBeVisible();
  expect(screen.getByLabelText('1 easy, 1 hard')).toBeVisible();
  expect(screen.queryByRole('header', { name: 'All caught up' })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  expect(screen).toHavePathname('/revise');
  expect(screen.getByRole('header', { name: 'All caught up' })).toBeVisible();
});

test('with the Forgot setting on, session complete counts the notes forgotten, and they come up tomorrow', async () => {
  changeSettings(db, user.id, forgotOn);
  note('a', { flashcard: { front: 'Q1', back: 'A1' } });
  note('b', { flashcard: { front: 'Q2', back: 'A2' } });

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Forgot/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

  expect(within(screen.getByLabelText('Reviewed')).getByText('2')).toBeVisible();
  expect(screen.getByLabelText('1 easy, 0 hard, 1 forgot')).toBeVisible();
  expect(screen.getByText('Next up:', { exact: false })).toHaveTextContent('Next up: 1 note tomorrow.');
});

test('a note reviewed on another device during the session is skipped and not rewritten', async () => {
  twoFlashcards();

  await openRevise();
  await startSession();
  const first = askedFlashcard();
  const elsewhere = reviewData(daysAhead(6));
  updateDocument(db, user.id, first, { reviewData: elsewhere });
  await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

  expect(getDocument(db, user.id, first)?.reviewData).toEqual(elsewhere);
  expect(screen.getByText('Card 2 of 2')).toBeVisible();
  await answerEveryCard();
  expect(within(screen.getByLabelText('Reviewed')).getByText('1')).toBeVisible();
  expect(screen.queryByText(/still due/)).toBeNull();
});

test('ending a session goes back to the picker, and the notes not reviewed stay due', async () => {
  note('a');
  note('b');

  await openRevise();
  await startSession();
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'End session' }));

  expect(screen).toHavePathname('/revise');
  expect(screen.getByRole('button', { name: /^Start · 1 note/ })).toBeVisible();
});

test('a session opened without picking decks goes to the picker', async () => {
  note('a');

  await renderRouter('./src/app', { initialUrl: '/revision' });

  expect(screen).toHavePathname('/revise');
  expect(screen.getByRole('header', { name: 'What to revise?' })).toBeVisible();
});

test('on a tablet the card is centred', async () => {
  setWindowSize(1194, 834);
  note('a', { flashcard: { front: 'Q1', back: 'A1' } });

  await openRevise();
  await startSession();

  expect(screen.getByTestId('revision-card')).toHaveStyle({ alignSelf: 'center', width: 680 });
});

// A local time, so the review day is the same date in any time zone.
async function setLocalClock(time: Date) {
  jest.setSystemTime(time);
  await signedIn();
}

const reviewDaysToPush = () => documentsToPush(db, user.id).filter((doc) => doc.contentType === 'reviewDay');

function pulledReviewDay(date: string) {
  const doc = { id: `reviewDay-${user.id}-${date}`, userId: user.id, contentType: 'reviewDay', date };
  storePull(db, user.id, [{ ...doc, createdAt: 1000, updatedAt: 1000, _deleted: false, serverEtag: '"e1"' }], {
    token: `pulled-${date}`,
  });
}

test('the first review of a day saves one review day for that local date, for the next sync', async () => {
  await setLocalClock(new Date(2026, 2, 1, 23, 30));
  note('a');
  note('b');

  await openRevise();
  await startSession();
  await answerEveryCard();

  expect(reviewDaysToPush()).toEqual([
    {
      id: 'reviewDay-uid-1-2026-03-01',
      userId: user.id,
      contentType: 'reviewDay',
      date: '2026-03-01',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      _deleted: false,
    },
  ]);
});

test('a review on a day another device has already saved leaves that day as it is', async () => {
  await setLocalClock(new Date(2026, 2, 1, 9, 0));
  pulledReviewDay('2026-03-01');
  note('a');

  await openRevise();
  await startSession();
  await answerEveryCard();

  expect(reviewDaysToPush()).toEqual([]);
});

test('a session whose every card was reviewed on another device saves no review day', async () => {
  await setLocalClock(new Date(2026, 2, 1, 9, 0));
  note('a');

  await openRevise();
  await startSession();
  updateDocument(db, user.id, 'a', { reviewData: reviewData(daysAhead(6)) });
  await answerEveryCard();

  expect(reviewDaysToPush()).toEqual([]);
  expect(screen.getByText('You reviewed 0 notes.')).toBeVisible();
});

test.each([
  [[], '1 day', '1'],
  [['2026-02-27', '2026-02-28'], '3 days', '3'],
])('after a review today, with review days %j before it, Session complete gives the streak as %s', async (before, streak, tile) => {
  await setLocalClock(new Date(2026, 2, 1, 9, 0));
  before.forEach(pulledReviewDay);
  note('a');

  await openRevise();
  await startSession();
  await answerEveryCard();

  expect(screen.getByText(`That’s your streak at ${streak}.`)).toBeVisible();
  expect(within(screen.getByLabelText('Day streak')).getByText(tile)).toBeVisible();
  expect(within(screen.getByLabelText('Reviewed')).getByText('1')).toBeVisible();
});
