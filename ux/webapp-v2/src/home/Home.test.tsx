import type { ReviewRating, SchedulingSettings } from '@memorylab/core';
import { createDocument, deleteDocument, saveRating, updateDocument, type NewDocument } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeApps, openApp } from '../test/renderApp';
import { homeDatabase } from './test/openHome';

// Local times. Months count from 0, so 10 is November; 26 November 2026 is a Thursday.
const at = (day: number, hours = 9, minutes = 0) => new Date(2026, 10, day, hours, minutes);
const justBeforeMidnight = at(26, 23, 50);

const settings: SchedulingSettings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };

const due = (time: Date, repetitions = 3) => ({ reviewData: { repetitions, nextReviewDate: time.toISOString() } });

let home: ReturnType<typeof homeDatabase>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: justBeforeMidnight });
  home = homeDatabase();
});

afterEach(() => {
  closeApps();
  vi.useRealTimers();
});

const region = (name: string) => screen.getByRole('region', { name });

/** Writes a document as if it had been made at `time`. */
function madeAt<T>(time: Date, write: () => T): T {
  const now = new Date();
  vi.setSystemTime(time);
  try {
    return write();
  } finally {
    vi.setSystemTime(now);
  }
}

function rate(noteId: string, rating: ReviewRating, time: Date) {
  saveRating(home.db, home.userId, noteId, rating, { kind: 'recall' }, settings, time);
}

describe("Home's revision", () => {
  it('counts the notes due today by the local day, and starts revision at the deck picker', async () => {
    expect(at(26, 23, 59).toISOString().slice(0, 10)).toBe(at(27, 0, 10).toISOString().slice(0, 10));
    home.note('overdue', due(at(20)));
    home.note('tonight', due(at(26, 23, 59)));
    home.note('after-midnight', due(at(27, 0, 10)));
    home.note('archived', { ...due(at(20)), isArchived: true });

    const { path } = await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent('2 notes due');
    await userEvent.click(within(revision).getByRole('link', { name: 'Start revision' }));
    expect(path()).toBe('/revision');
  });

  it('says how many notes are due tomorrow once you are caught up, and offers no quiz', async () => {
    home.note('reviewed', due(at(26, 9)));
    rate('reviewed', 'Easy', at(26, 10));
    updateDocument(home.db, home.userId, 'reviewed', due(new Date(2026, 11, 20)));
    home.note('first-thing-tomorrow', due(at(27, 0, 10)));
    home.note('late-tomorrow', due(at(27, 23, 59)));
    home.note('day-after', due(at(28, 0, 5)));
    home.note('day-after-too', due(at(28, 1)));

    await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent('All caught up');
    expect(revision).toHaveTextContent('1 note revised today');
    expect(revision).toHaveTextContent('Next: 2 notes due tomorrow');
    expect(within(revision).queryByRole('link', { name: 'Start revision' })).toBeNull();
    expect(screen.queryByText(/quiz/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /quiz/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /quiz/i })).toBeNull();
  });

  it.each([
    ['on a day this week', [at(29), at(29, 20), at(30)], 'Next: 2 notes due on Sunday'],
    ['in a week or more', [new Date(2026, 11, 20, 9)], 'Next: 1 note due on 20 December'],
  ])('says when the next notes are due with none due tomorrow, when that is %s', async (_when, dates, said) => {
    dates.forEach((date, n) => home.note(`n${n}`, due(date)));

    await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent(said);
    expect(revision).not.toHaveTextContent('tomorrow');
  });

  it('names no next notes when none are coming up', async () => {
    home.note('stopped', { reviewData: { repetitions: 0 } });

    await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent('All caught up');
    expect(revision).not.toHaveTextContent('Next:');
  });
});

describe("Home's revision for an account with nothing to revise yet", () => {
  it('asks for a first note, and opens New note', async () => {
    home.deck('cells', 'Cells');

    const { path } = await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent('Write your first note');
    expect(revision).not.toHaveTextContent(/caught up|0 notes|revise today/i);
    await userEvent.click(within(revision).getByRole('link', { name: 'Write a note' }));
    expect(path()).toBe('/notes/new');
  });

  it.each([
    ['tomorrow', [at(27, 8), at(27, 20), at(29)], 'Your first notes are due tomorrow'],
    ['later this week', [at(29), at(30)], 'Your first note is due on Sunday'],
    ['in a week or more', [new Date(2026, 11, 20, 9)], 'Your first note is due on 20 December'],
    ['next year', [new Date(2027, 0, 5, 9)], 'Your first note is due on 5 January 2027'],
  ])('says when the first notes are due, when that is %s, in place of asking to revise today', async (_when, dates, said) => {
    dates.forEach((date, n) => home.note(`n${n}`, due(date, 0)));

    await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent(said);
    expect(revision).not.toHaveTextContent('Revise today');
  });

  it('says when the next notes are due once a streak has ended', async () => {
    home.note('n1', due(at(20)));
    rate('n1', 'Easy', at(20));
    updateDocument(home.db, home.userId, 'n1', due(at(27)));

    await home.openHome();

    expect(region('Today’s revision')).toHaveTextContent('Your next note is due tomorrow');
  });

  it('promises no date when no note is in revision', async () => {
    home.deck('old', 'Old course', { isArchived: true });
    home.note('stopped', { reviewData: { repetitions: 0 } });
    home.note('paused', { topicId: 'old', ...due(at(27)) });

    await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent('No notes are coming up');
    expect(revision).not.toHaveTextContent(/revise today to/i);
  });

  it('asks to revise today when a first note is due', async () => {
    home.note('n1', due(at(26, 8), 0));

    await home.openHome();

    expect(region('Today’s revision')).toHaveTextContent('Revise today to start a streak');
  });
});

describe("Home's due decks", () => {
  it('counts the decks with notes due, not notes outside a deck', async () => {
    home.deck('cells', 'Cells');
    home.note('in-deck', { topicId: 'cells', ...due(at(26, 8)) });
    home.note('loose', due(at(26, 8)));
    home.note('deck-gone', { topicId: 'gone', ...due(at(26, 8)) });

    await home.openHome();

    const revision = region('Today’s revision');
    expect(revision).toHaveTextContent('3 notes due');
    expect(revision).toHaveTextContent('1 deck');
    expect(revision).not.toHaveTextContent('2 decks');
  });

  it('shows the three decks with most due, gathers the rest, and keeps notes outside a deck apart', async () => {
    for (const [id, count] of [['a', 3], ['b', 2], ['c', 2], ['d', 1], ['e', 1]] as const) {
      home.deck(id, `Deck ${id}`);
      for (let i = 0; i < count; i++) home.note(`${id}${i}`, { topicId: id, ...due(at(26, 8)) });
    }
    home.note('loose', due(at(26, 8)));

    await home.openHome();

    expect(within(region('Today’s revision')).getByRole('img', { name: /^Due by deck/ })).toHaveAccessibleName(
      'Due by deck: Deck a 3, Deck b 2, Deck c 2, 2 more decks 2, Ungrouped 1',
    );
  });

  it('counts no deck among the rest when only notes outside a deck come after the first three', async () => {
    for (const id of ['a', 'b', 'c']) {
      home.deck(id, `Deck ${id}`);
      home.note(`${id}1`, { topicId: id, ...due(at(26, 8)) });
      home.note(`${id}2`, { topicId: id, ...due(at(26, 8)) });
    }
    home.note('loose', due(at(26, 8)));

    await home.openHome();

    expect(within(region('Today’s revision')).getByRole('img', { name: /^Due by deck/ })).toHaveAccessibleName(
      'Due by deck: Deck a 2, Deck b 2, Deck c 2, Ungrouped 1',
    );
  });
});

describe("Home's week", () => {
  it('counts the notes revised on each day from Monday to today by the date each review was saved with', async () => {
    for (const id of ['a', 'b', 'c']) home.note(id, due(at(20)));
    rate('a', 'Easy', at(22, 20)); // Sunday, the week before
    rate('a', 'Easy', at(23, 9));
    rate('b', 'Hard', at(23, 18));
    rate('c', 'Easy', at(24, 9));
    rate('a', 'Hard', at(26, 8));
    rate('b', 'Easy', at(26, 9));
    rate('c', 'Forgot', at(26, 23, 0));
    // Saved on Tuesday in Los Angeles, which was already Wednesday here.
    createDocument(home.db, {
      id: 'review-b-2026-11-24',
      userId: home.userId,
      contentType: 'review',
      noteId: 'b',
      date: '2026-11-24',
      rating: 'Easy',
      reviewedAt: at(25, 9).toISOString(),
    } as NewDocument);

    await home.openHome();

    const week = region('This week');
    expect(within(week).getByRole('img', { name: /^Notes revised per day/ })).toHaveAccessibleName(
      'Notes revised per day this week: Monday 2, Tuesday 2, Wednesday 0, Thursday 3 so far',
    );
    expect(within(week).getByText('Notes revised').parentElement).toHaveTextContent(/^7 Notes revised$/);
  });

  it('counts the notes captured since Monday', async () => {
    madeAt(at(22, 23, 30), () => home.note('sunday'));
    madeAt(at(23, 0, 10), () => home.note('monday'));
    madeAt(at(26, 9), () => home.note('today'));

    await home.openHome();

    expect(within(region('This week')).getByText('Notes captured').parentElement).toHaveTextContent(
      /^2 Notes captured$/,
    );
  });
});

describe("Home's Up next", () => {
  it('lists decks due today, most due first, then decks due within the next six days, soonest first', async () => {
    home.deck('few', 'Few due');
    home.deck('many', 'Many due');
    home.deck('tomorrow', 'Tomorrow');
    home.deck('sixth', 'Six days on');
    home.deck('seventh', 'Seven days on');
    home.deck('later', 'Later');
    home.deck('shelved', 'Shelved', { isArchived: true });
    home.note('f1', { topicId: 'few', ...due(at(26, 8)) });
    home.note('m1', { topicId: 'many', ...due(at(25)) });
    home.note('m2', { topicId: 'many', ...due(at(26, 23, 55)) });
    home.note('t1', { topicId: 'tomorrow', ...due(at(27, 0, 10)) });
    home.note('t2', { topicId: 'tomorrow', ...due(at(30)) });
    home.note('s1', { topicId: 'sixth', ...due(new Date(2026, 11, 2, 23, 59)) });
    home.note('v1', { topicId: 'seventh', ...due(new Date(2026, 11, 3, 0, 5)) });
    home.note('l1', { topicId: 'later', ...due(new Date(2026, 11, 20)) });
    home.note('x1', { topicId: 'shelved', ...due(at(26, 8)) });

    await home.openHome();

    const decks = within(region('Up next')).getAllByRole('link');
    expect(decks.map((deck) => deck.textContent)).toEqual([
      expect.stringMatching(/^Many due.*2 due$/),
      expect.stringMatching(/^Few due.*1 due$/),
      expect.stringMatching(/^Tomorrow.*Due tomorrow$/),
      expect.stringMatching(/^Six days on.*Due Wed$/),
    ]);
    expect(decks[0]).toHaveAttribute('href', '/decks/many');
  });

  it('shows at most six decks, and no See all', async () => {
    for (let i = 1; i <= 8; i++) {
      home.deck(`d${i}`, `Deck ${i}`);
      home.note(`n${i}`, { topicId: `d${i}`, ...due(at(26, 8)) });
    }

    await home.openHome();

    const upNext = region('Up next');
    expect(within(upNext).getAllByRole('link', { name: /^Deck \d/ })).toHaveLength(6);
    expect(within(upNext).queryByRole('link', { name: /see all/i })).toBeNull();
  });

  it("links the notes that aren't in a deck to All notes' Ungrouped filter", async () => {
    home.deck('cells', 'Cells');
    home.deck('gone', 'Gone');
    home.deck('shelved', 'Shelved', { isArchived: true });
    home.note('loose-1');
    home.note('loose-2', { topicId: null });
    home.note('deck-deleted', { topicId: 'gone' });
    home.note('in-deck', { topicId: 'cells' });
    home.note('in-archived-deck', { topicId: 'shelved' });
    deleteDocument(home.db, home.userId, 'gone');

    const { path } = await home.openHome();

    await userEvent.click(within(region('Up next')).getByRole('link', { name: /3 notes aren’t in a deck yet/ }));
    expect(path()).toBe('/notes?filter=ungrouped');
  });

  it('says nothing about notes outside decks when every note is in one', async () => {
    home.deck('cells', 'Cells');
    home.note('in-deck', { topicId: 'cells' });

    await home.openHome();

    expect(screen.queryByText(/in a deck yet/)).toBeNull();
  });
});

describe("Home's Your notes", () => {
  it('puts every note in one of New, Learning, Young and Mature, by its revisions and the local days to its next review', async () => {
    home.note('never-rated');
    home.note('new', due(at(27), 0));
    home.note('once', due(at(27), 1));
    home.note('twice-far-off', due(new Date(2026, 11, 26), 2));
    home.note('thrice-overdue', due(at(20), 3));
    home.note('20-days', due(new Date(2026, 11, 16, 23, 59), 3));
    // 20 days and 20 minutes from now, but 21 local days.
    home.note('21-days', due(new Date(2026, 11, 17, 0, 10), 3));
    home.note('22-days', due(new Date(2026, 11, 18, 9), 7));

    await home.openHome();

    const notes = region('Your notes');
    expect(within(notes).getByRole('img')).toHaveAccessibleName('8 notes: 2 new, 2 learning, 2 young and 2 mature');
  });
});

describe("Home's Recently captured", () => {
  it('lists the five notes captured last, newest first, each linking to its note', async () => {
    home.deck('cells', 'Cell Biology');
    for (let i = 1; i <= 6; i++)
      madeAt(at(20 + i), () => home.note(`note-${i}`, { title: `Note ${i}`, topicId: i === 6 ? 'cells' : undefined }));

    const { path } = await home.openHome();

    const recent = region('Recently captured');
    const rows = within(recent).getAllByRole('link', { name: /^Note \d/ });
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Note 6Cell Biology/),
      expect.stringMatching(/^Note 5Not in a deck/),
      expect.stringMatching(/^Note 4/),
      expect.stringMatching(/^Note 3/),
      expect.stringMatching(/^Note 2/),
    ]);
    await userEvent.click(rows[0]!);
    expect(path()).toBe('/notes/note-6');
  });
});

describe("Home's Notes you found hard", () => {
  it('lists the notes last rated Hard or Forgot in the last three sessions, and practises them', async () => {
    for (const id of ['latest-hard', 'forgot', 'too-long-ago', 'since-easy', 'archived'])
      home.note(id, { title: id, ...due(at(1)) });
    rate('too-long-ago', 'Hard', at(20));
    rate('forgot', 'Forgot', at(22));
    rate('since-easy', 'Hard', at(24));
    rate('since-easy', 'Easy', at(26));
    rate('latest-hard', 'Hard', at(26, 9, 30));
    rate('archived', 'Hard', at(26));
    updateDocument(home.db, home.userId, 'archived', { isArchived: true });

    const { path } = await home.openHome();

    const hard = region('Notes you found hard');
    expect(
      within(hard)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual([expect.stringContaining('latest-hard'), expect.stringContaining('forgot')]);
    await userEvent.click(within(hard).getByRole('link', { name: 'Practise these 2' }));
    expect(path()).toBe('/revision/session?notes=latest-hard,forgot');
  });

  it('offers to practise the one note found hard', async () => {
    home.note('only-hard', due(at(1)));
    rate('only-hard', 'Hard', at(26));

    const { path } = await home.openHome();

    await userEvent.click(within(region('Notes you found hard')).getByRole('link', { name: 'Practise this note' }));
    expect(path()).toBe('/revision/session?notes=only-hard');
  });

  it('offers nothing to practise when no note was found hard', async () => {
    home.note('easy', due(at(1)));
    rate('easy', 'Easy', at(26));

    await home.openHome();

    expect(within(region('Notes you found hard')).queryByRole('link', { name: /Practise/ })).toBeNull();
  });
});

describe('Home when storage fails', () => {
  it('says it could not read your notes, rather than staying blank', async () => {
    home.storage.read = () => Promise.reject(new Error('This browser keeps no lasting storage'));

    openApp('/', home.firebase, home.storage);

    expect(await screen.findByRole('alert')).toHaveTextContent('Home couldn’t read your notes');
  });

  it('keeps what it last read, and says it may be out of date, when a later read fails', async () => {
    home.note('n1', due(at(20)));
    await home.openHome();

    home.storage.read = () => Promise.reject(new Error('The database closed'));
    await act(() => home.storage.write('updateDocument', home.userId, 'n1', { title: 'Renamed' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('may be out of date');
    expect(region('Today’s revision')).toHaveTextContent('1 note due');
  });
});

describe('Home over time', () => {
  it('reads again after a write in any tab', async () => {
    home.note('n1', due(at(20)));
    await home.openHome();
    expect(region('Today’s revision')).toHaveTextContent('1 note due');

    await act(() => home.storage.write('updateDocument', home.userId, 'n1', { reviewData: due(at(30)).reviewData }));

    expect(await screen.findByText('All caught up')).toBeInTheDocument();
  });

  it('counts the next local day as today once midnight passes', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      now: justBeforeMidnight,
      shouldAdvanceTime: true,
    });
    home.note('tomorrow', due(at(27, 8)));
    await home.openHome();
    expect(region('Today’s revision')).toHaveTextContent('All caught up');

    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));

    const revision = region('Today’s revision');
    await waitFor(() => expect(within(revision).getByRole('link', { name: 'Start revision' })).toBeInTheDocument());
    expect(revision).toHaveTextContent('1 note due');
    expect(revision).not.toHaveTextContent('All caught up');
  });
});
