import { saveRating, updateDocument } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deckApp } from '../decks/test/deckApp';
import { archivePage } from '../pages/pageStore';

// Local times; months count from 0, so 10 is November. 26 November 2026, at noon.
const at = (month: number, day: number, hours = 9) => new Date(2026, month, day, hours);
const now = at(10, 26, 12);
const dueYesterday = { reviewData: { repetitions: 3, nextReviewDate: at(10, 25).toISOString() } };

let app: ReturnType<typeof deckApp>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  app = deckApp();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Writes as if at `time`, as the time of an archive is the time of its write. */
function on<T>(time: Date, write: () => T): T {
  vi.setSystemTime(time);
  try {
    return write();
  } finally {
    vi.setSystemTime(now);
  }
}

const archive = (id: string, time: Date) => on(time, () => updateDocument(app.db, app.userId, id, { isArchived: true }));
const archiveWithSubPages = (id: string, time: Date) => on(time, () => archivePage(app.db, app.userId, id));

const page = (title: string, fields: Record<string, unknown> = {}) =>
  app.deck(title, { contentType: 'page', content: null, parentId: null, ...fields });

const main = () => screen.getByRole('main');
const sidebar = () => screen.getByRole('navigation', { name: 'Main' });
const section = (name: string | RegExp) => within(main()).getByRole('region', { name });
const archiveHeading = () => screen.findByRole('heading', { level: 1, name: 'Archive' });

/** Each archived item a section lists, as the texts it shows outside its buttons. */
function listed(name: string | RegExp) {
  return within(section(name))
    .getAllByRole('listitem')
    .map((item) =>
      [...item.querySelectorAll('*')]
        .filter((el) => el.children.length === 0 && el.textContent && !el.closest('button'))
        .map((el) => el.textContent),
    );
}

async function openArchive() {
  const view = app.open('/archive');
  await archiveHeading();
  await within(main()).findAllByRole('listitem');
  return view;
}

/** The sidebar's Decks tree, as each topic and the rows under it. */
function deckTree() {
  return within(within(sidebar()).getByRole('region', { name: 'Decks' }))
    .getAllByRole('button', { expanded: true })
    .map((topic) => [topic.textContent, within(topic.closest('li')!).getAllByRole('link').map((row) => row.textContent)]);
}

/** The sidebar's Pages tree, each page indented by its depth. */
function pageTree() {
  const pages = within(sidebar()).getByRole('region', { name: 'Pages' });
  const lines: string[] = [];
  const walk = (list: Element, depth: number) => {
    for (const item of [...list.children].filter((child) => child.tagName === 'LI')) {
      lines.push(`${'  '.repeat(depth)}${within(item as HTMLElement).getAllByRole('link')[0]!.textContent}`);
      const children = item.querySelector(':scope > ul');
      if (children) walk(children, depth + 1);
    }
  };
  const top = pages.querySelector('ul');
  if (top) walk(top, 0);
  return lines;
}

async function expandAllPages() {
  const pages = within(sidebar()).getByRole('region', { name: 'Pages' });
  for (;;) {
    const closed = within(pages).queryAllByRole('button', { expanded: false });
    if (closed.length === 0) return;
    await act(async () => closed[0]!.click());
  }
}

describe('the Archive', () => {
  it('lists archived decks, pages and notes in their own sections, the latest archived first', async () => {
    const chemistry = app.deck('Organic Chemistry');
    for (let i = 0; i < 3; i++) app.note({ topicId: chemistry });
    archive(chemistry, at(9, 3));
    const french = app.deck('French basics');
    app.note({ topicId: french });
    archive(french, at(7, 14));

    const planning = page('Semester 1 planning');
    const week1 = page('Week 1', { parentId: planning });
    page('Week 2', { parentId: week1 });
    archiveWithSubPages(planning, at(9, 12));
    const thesis = page('Thesis reading');
    archive(page('Week 1 — Membranes', { parentId: thesis }), at(9, 5));

    const cells = app.deck('Cell Biology');
    archive(app.note({ title: 'Old exam timetable', topicId: cells }), at(10, 2));
    archive(app.note({ title: 'Bubble sort' }), at(8, 1));
    archive(app.note({ title: 'Last year', topicId: cells }), new Date(2025, 11, 30));

    await openArchive();

    expect(listed('Decks · 2')).toEqual([
      ['Organic Chemistry', '3 notes · Archived 3 Oct'],
      ['French basics', '1 note · Archived 14 Aug'],
    ]);
    expect(listed('Pages · 2')).toEqual([
      ['Semester 1 planning', 'Archived 12 Oct · its 2 sub-pages are archived with it'],
      ['Week 1 — Membranes', 'From Thesis reading · Archived 5 Oct'],
    ]);
    expect(listed('Notes · 3')).toEqual([
      ['Old exam timetable', 'Cell Biology · Archived 2 Nov'],
      ['Bubble sort', 'Ungrouped · Archived 1 Sep'],
      ['Last year', 'Cell Biology · Archived 30 Dec 2025'],
    ]);
  });

  it('lists a note in an archived deck under that deck alone, and a note archived itself under Notes alone', async () => {
    const verbs = app.deck('Spanish verbs');
    app.note({ title: 'Ser and estar', topicId: verbs });
    app.note({ title: 'Por and para', topicId: verbs });
    archive(app.note({ title: 'Vosotros forms', topicId: verbs }), at(10, 20));
    archive(verbs, at(10, 21));

    await openArchive();

    expect(listed('Decks · 1')).toEqual([['Spanish verbs', '2 notes · Archived 21 Nov']]);
    expect(listed('Notes · 1')).toEqual([['Vosotros forms', 'Spanish verbs · Archived 20 Nov']]);
  });

  it('says so when nothing is archived', async () => {
    app.note({ title: 'Mitochondria' });
    app.open('/archive');
    await archiveHeading();

    expect(await within(main()).findByText('Nothing is archived.')).toBeInTheDocument();
    expect(within(main()).queryByRole('region')).toBeNull();
  });

  it('says so when it cannot read the archive', async () => {
    app.refuseReads('disk I/O error');
    app.open('/archive');
    await archiveHeading();

    expect(await within(main()).findByRole('alert')).toHaveTextContent('Memory Lab couldn’t read your archive.');
  });

  it('opens an archived note or page from its title', async () => {
    const note = app.note({ title: 'Bubble sort' });
    archive(note, at(10, 1));
    const thesis = page('Thesis reading');
    archive(thesis, at(10, 1));
    const view = await openArchive();

    await userEvent.click(within(section(/^Notes/)).getByRole('link', { name: /Bubble sort/ }));
    expect(view.path()).toBe(`/notes/${note}`);

    act(() => void view.router.navigate('/archive'));
    await archiveHeading();
    await userEvent.click(await within(main()).findByRole('link', { name: /Thesis reading/ }));
    expect(view.path()).toBe(`/pages/${thesis}`);
  });
});

describe('restoring a note', () => {
  it('puts it back in its deck, for revision and the next push', async () => {
    const user = userEvent.setup();
    const cells = app.deck('Cell Biology');
    const note = app.note({ title: 'Old exam timetable', topicId: cells, ...dueYesterday });
    archive(note, at(10, 2));
    app.synced();
    await openArchive();

    await user.click(within(section(/^Notes/)).getByRole('button', { name: 'Restore Old exam timetable' }));

    expect(await screen.findByText('Old exam timetable restored to Cell Biology.')).toBeInTheDocument();
    await waitFor(() => expect(within(main()).queryByRole('region', { name: /^Notes/ })).toBeNull());
    expect(app.row(note)).toMatchObject({ document: { isArchived: false, topicId: cells }, pendingPush: true });
    expect(deckTree()).toEqual([['Ungrouped', ['Cell Biology 1 due']]]);
  });

  it('puts it in Ungrouped when its deck was deleted', async () => {
    const user = userEvent.setup();
    const gone = app.deck('Gone deck');
    const note = app.note({ title: 'Bubble sort', topicId: gone });
    archive(note, at(10, 2));
    updateDocument(app.db, app.userId, gone, { _deleted: true });
    const view = await openArchive();

    expect(listed(/^Notes/)).toEqual([['Bubble sort', 'Ungrouped · Archived 2 Nov']]);
    await user.click(screen.getByRole('button', { name: 'Restore Bubble sort' }));
    expect(await screen.findByText('Bubble sort restored to Ungrouped.')).toBeInTheDocument();

    act(() => void view.router.navigate('/notes?filter=ungrouped'));
    expect(await screen.findByRole('link', { name: /Bubble sort/ })).toBeInTheDocument();
  });

  it('puts it back in its archived deck, which keeps it out of revision until the deck is restored', async () => {
    const user = userEvent.setup();
    const verbs = app.deck('Spanish verbs');
    const note = app.note({ title: 'Vosotros forms', topicId: verbs, ...dueYesterday });
    archive(note, at(10, 20));
    archive(verbs, at(10, 21));
    await openArchive();

    await user.click(screen.getByRole('button', { name: 'Restore Vosotros forms' }));

    expect(
      await screen.findByText('Vosotros forms restored to Spanish verbs. It won’t come up in revision while Spanish verbs is archived.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(listed(/^Decks/)).toEqual([['Spanish verbs', '1 note · Archived 21 Nov']]));
    expect(within(sidebar()).getByRole('link', { name: /^Revise/ })).not.toHaveTextContent(/due/);

    await user.click(screen.getByRole('button', { name: 'Restore Spanish verbs' }));
    await waitFor(() => expect(within(sidebar()).getByRole('link', { name: /^Revise/ })).toHaveTextContent('Revise 1 due'));
  });

  it('says so when it fails, and keeps the note archived', async () => {
    const user = userEvent.setup();
    const note = app.note({ title: 'Bubble sort' });
    archive(note, at(10, 2));
    await openArchive();
    app.failOn(note);

    await user.click(screen.getByRole('button', { name: 'Restore Bubble sort' }));

    expect(await screen.findByText('Memory Lab couldn’t restore Bubble sort. Try again.')).toBeInTheDocument();
    expect(app.stored(note)?.isArchived).toBe(true);
    expect(listed(/^Notes/)).toEqual([['Bubble sort', 'Ungrouped · Archived 2 Nov']]);
  });
});

describe('restoring a deck', () => {
  it('puts it back under its topic, and its notes come up for revision again', async () => {
    const user = userEvent.setup();
    const biology = app.topic('Biology');
    const cells = app.deck('Cell Biology', { topicId: biology });
    app.note({ topicId: cells, ...dueYesterday });
    app.note({ topicId: cells, ...dueYesterday });
    archive(cells, at(10, 3));
    app.synced();
    await openArchive();
    expect(within(sidebar()).getByRole('link', { name: /^Revise/ })).not.toHaveTextContent(/due/);

    await user.click(screen.getByRole('button', { name: 'Restore Cell Biology' }));

    expect(await screen.findByText('Cell Biology restored. Its notes come up for revision again.')).toBeInTheDocument();
    await waitFor(() => expect(deckTree()).toEqual([['Biology', ['Cell Biology 2 due']]]));
    expect(within(sidebar()).getByRole('link', { name: /^Revise/ })).toHaveTextContent('Revise 2 due');
    expect(app.row(cells)).toMatchObject({ document: { isArchived: false, topicId: biology }, pendingPush: true });
    expect(within(main()).queryByRole('region', { name: /^Decks/ })).toBeNull();
  });

  it('leaves a note archived on its own in the archive', async () => {
    const user = userEvent.setup();
    const verbs = app.deck('Spanish verbs');
    const note = app.note({ title: 'Vosotros forms', topicId: verbs, ...dueYesterday });
    archive(note, at(10, 20));
    archive(verbs, at(10, 21));
    await openArchive();

    await user.click(screen.getByRole('button', { name: 'Restore Spanish verbs' }));

    await waitFor(() => expect(within(main()).queryByRole('region', { name: /^Decks/ })).toBeNull());
    expect(listed(/^Notes/)).toEqual([['Vosotros forms', 'Spanish verbs · Archived 20 Nov']]);
    expect(app.stored(note)?.isArchived).toBe(true);
  });

  it('says so when it fails, and keeps the deck archived', async () => {
    const user = userEvent.setup();
    const cells = app.deck('Cell Biology');
    archive(cells, at(10, 3));
    await openArchive();
    app.failOn(cells);

    await user.click(screen.getByRole('button', { name: 'Restore Cell Biology' }));

    expect(await screen.findByText('Memory Lab couldn’t restore Cell Biology. Try again.')).toBeInTheDocument();
    expect(app.stored(cells)?.isArchived).toBe(true);
  });
});

describe('restoring a page', () => {
  it('puts it and its sub-pages back under its parent, and the Archive keeps working', async () => {
    const user = userEvent.setup();
    const thesis = page('Thesis reading');
    const week1 = page('Week 1', { parentId: thesis });
    const reading = page('Reading list', { parentId: week1 });
    archiveWithSubPages(week1, at(10, 5));
    const note = app.note({ title: 'Bubble sort' });
    archive(note, at(10, 2));
    app.synced();
    await openArchive();
    expect(listed(/^Pages/)).toEqual([['Week 1', 'From Thesis reading · Archived 5 Nov · its sub-page is archived with it']]);

    await user.click(screen.getByRole('button', { name: 'Restore Week 1' }));

    expect(await screen.findByText('Week 1 restored, with its sub-page.')).toBeInTheDocument();
    await waitFor(() => expect(within(main()).queryByRole('region', { name: /^Pages/ })).toBeNull());
    await expandAllPages();
    expect(pageTree()).toEqual(['Thesis reading', '  Week 1', '    Reading list']);
    for (const id of [week1, reading]) expect(app.row(id)).toMatchObject({ document: { isArchived: false }, pendingPush: true });

    await user.click(screen.getByRole('button', { name: 'Restore Bubble sort' }));
    expect(await screen.findByText('Bubble sort restored to Ungrouped.')).toBeInTheDocument();
    expect(await within(main()).findByText('Nothing is archived.')).toBeInTheDocument();
  });

  it('puts it at the top level when its parent was deleted', async () => {
    const user = userEvent.setup();
    const thesis = page('Thesis reading');
    const week1 = page('Week 1', { parentId: thesis });
    archive(week1, at(10, 5));
    updateDocument(app.db, app.userId, thesis, { _deleted: true });
    await openArchive();
    expect(listed(/^Pages/)).toEqual([['Week 1', 'Archived 5 Nov']]);

    await user.click(screen.getByRole('button', { name: 'Restore Week 1' }));

    await waitFor(() => expect(pageTree()).toEqual(['Week 1']));
  });

  it('lists pages whose parents form a loop once, and restores them together', async () => {
    const user = userEvent.setup();
    const first = page('Loop one');
    const second = page('Loop two', { parentId: first });
    updateDocument(app.db, app.userId, first, { parentId: second });
    archive(first, at(10, 5));
    archive(second, at(10, 5));
    await openArchive();

    const [[title, meta]] = listed('Pages · 1') as [[string, string]];
    expect(meta).toBe('Archived 5 Nov · its sub-page is archived with it');
    await user.click(screen.getByRole('button', { name: `Restore ${title}` }));

    expect(await screen.findByText(`${title} restored, with its sub-page.`)).toBeInTheDocument();
    for (const id of [first, second]) expect(app.stored(id)?.isArchived).toBe(false);
  });

  it('lists a loop once with the archived pages beneath it, whatever order they are stored in', async () => {
    page('Beneath the loop', { id: 'beneath', parentId: 'loop-one' });
    page('Loop one', { id: 'loop-one', parentId: 'loop-two' });
    page('Loop two', { id: 'loop-two', parentId: 'loop-one' });
    for (const id of ['beneath', 'loop-one', 'loop-two']) archive(id, at(10, 5));
    await openArchive();

    expect(listed('Pages · 1')).toEqual([[expect.stringMatching(/^Loop/), 'Archived 5 Nov · its 2 sub-pages are archived with it']]);
  });

  it('counts an archived page beneath an open sub-page as restoring with the page above', async () => {
    const user = userEvent.setup();
    const thesis = page('Thesis reading');
    const week1 = page('Week 1', { parentId: thesis });
    const reading = page('Reading list', { parentId: week1 });
    archive(thesis, at(10, 5));
    archive(reading, at(10, 6));
    await openArchive();

    expect(listed('Pages · 1')).toEqual([['Thesis reading', 'Archived 5 Nov · its sub-page is archived with it']]);
    await user.click(screen.getByRole('button', { name: 'Restore Thesis reading' }));

    expect(await screen.findByText('Thesis reading restored, with its sub-page.')).toBeInTheDocument();
    expect(app.stored(reading)?.isArchived).toBe(false);
  });

  it('says so when it fails, and keeps the page and its sub-pages archived', async () => {
    const user = userEvent.setup();
    const week1 = page('Week 1');
    const reading = page('Reading list', { parentId: week1 });
    archiveWithSubPages(week1, at(10, 5));
    await openArchive();
    app.failOn(reading);

    await user.click(screen.getByRole('button', { name: 'Restore Week 1' }));

    expect(await screen.findByText('Memory Lab couldn’t restore Week 1. Try again.')).toBeInTheDocument();
    expect(app.stored(week1)?.isArchived).toBe(true);
    expect(app.stored(reading)?.isArchived).toBe(true);
  });
});

describe('deleting an archived deck', () => {
  const dialog = () => screen.findByRole('alertdialog', { name: 'Delete Spanish verbs for good?' });

  function verbsDeck() {
    const verbs = app.deck('Spanish verbs');
    const kept = [app.note({ title: 'Ser and estar', topicId: verbs }), app.note({ title: 'Por and para', topicId: verbs })];
    const shelved = app.note({ title: 'Vosotros forms', topicId: verbs });
    archive(shelved, at(10, 20));
    archive(verbs, at(10, 21));
    app.synced();
    return { verbs, kept, shelved };
  }

  it('asks first, and Cancel deletes nothing', async () => {
    const user = userEvent.setup();
    const { verbs } = verbsDeck();
    await openArchive();

    await user.click(screen.getByRole('button', { name: 'Delete Spanish verbs for good' }));
    const asked = await dialog();
    expect(asked).toHaveTextContent('What happens to its 2 notes?');
    await user.click(within(asked).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(app.row(verbs)).toMatchObject({ document: { _deleted: false }, pendingPush: false });
  });

  it('deletes the deck for good and keeps its notes in Ungrouped, marked for the next push', async () => {
    const user = userEvent.setup();
    const { verbs, kept, shelved } = verbsDeck();
    await openArchive();

    await user.click(screen.getByRole('button', { name: 'Delete Spanish verbs for good' }));
    const asked = await dialog();
    expect(within(asked).getByRole('radio', { name: /Keep them/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(asked).getByRole('button', { name: 'Delete deck' }));

    expect(await screen.findByText('Spanish verbs deleted. Its 2 notes are in Ungrouped.')).toBeInTheDocument();
    expect(app.row(verbs)).toMatchObject({ document: { _deleted: true }, pendingPush: true });
    for (const id of kept) expect(app.row(id)).toMatchObject({ document: { _deleted: false, topicId: null }, pendingPush: true });
    await waitFor(() => expect(within(main()).queryByRole('region', { name: /^Decks/ })).toBeNull());
    expect(listed(/^Notes/)).toEqual([['Vosotros forms', expect.stringMatching(/^Ungrouped · /)]]);
    expect(app.stored(shelved)?.isArchived).toBe(true);
  });

  it('deletes its notes too when asked, but not a note archived on its own', async () => {
    const user = userEvent.setup();
    const { kept, shelved } = verbsDeck();
    await openArchive();

    await user.click(screen.getByRole('button', { name: 'Delete Spanish verbs for good' }));
    const asked = await dialog();
    await user.click(within(asked).getByRole('radio', { name: /Delete them too/ }));
    await user.click(within(asked).getByRole('button', { name: 'Delete deck and notes' }));

    expect(await screen.findByText('Spanish verbs and its 2 notes deleted.')).toBeInTheDocument();
    for (const id of kept) expect(app.row(id)).toMatchObject({ document: { _deleted: true }, pendingPush: true });
    expect(app.row(shelved)).toMatchObject({ document: { _deleted: false, isArchived: true } });
  });

  it('says so when it fails, and changes nothing', async () => {
    const user = userEvent.setup();
    const { verbs, kept } = verbsDeck();
    await openArchive();
    app.failOn(kept[1]!);

    await user.click(screen.getByRole('button', { name: 'Delete Spanish verbs for good' }));
    const asked = await dialog();
    await user.click(within(asked).getByRole('button', { name: 'Delete deck' }));

    expect(await within(asked).findByRole('alert')).toHaveTextContent(
      'Memory Lab couldn’t delete Spanish verbs. Nothing was changed. Try again.',
    );
    expect(app.row(verbs)).toMatchObject({ document: { _deleted: false }, pendingPush: false });
    for (const id of kept) expect(app.row(id)).toMatchObject({ document: { topicId: verbs }, pendingPush: false });
  });
});

describe('revision', () => {
  function library() {
    const cells = app.deck('Cell Biology');
    const verbs = app.deck('Spanish verbs');
    app.note({ title: 'Mitochondria', topicId: cells, ...dueYesterday });
    archive(app.note({ title: 'Old exam timetable', topicId: cells, ...dueYesterday }), at(10, 2));
    app.note({ title: 'Ser and estar', topicId: verbs, ...dueYesterday });
    archive(verbs, at(10, 21));
    archive(page('Thesis reading'), at(10, 5));
    return { cells, verbs };
  }

  it('leaves out archived notes, notes in archived decks and archived pages, on Home, in Revise and in the sidebar', async () => {
    library();
    const view = app.open('/');

    expect(await screen.findByRole('region', { name: 'Today’s revision' })).toHaveTextContent('1 note due');
    await waitFor(() => expect(within(sidebar()).getByRole('link', { name: /^Revise/ })).toHaveTextContent('Revise 1 due'));
    expect(deckTree()).toEqual([['Ungrouped', ['Cell Biology 1 due']]]);
    expect(within(sidebar()).queryByRole('link', { name: 'Thesis reading' })).toBeNull();

    act(() => void view.router.navigate('/revision'));
    const picker = await screen.findByRole('dialog', { name: 'Start revision' });
    expect(within(picker).getByRole('status')).toHaveTextContent('1 note');
    expect(within(picker).queryByRole('checkbox', { name: /Spanish verbs/ })).toBeNull();
  });

  it("leaves a note in an archived deck out of Home's notes found hard, and out of a session started with it", async () => {
    const settings = { targetRecall: 0.9, longestGapDays: 365, forgotButton: false };
    const verbs = app.deck('Spanish verbs');
    const shelved = app.note({ title: 'Ser and estar', topicId: verbs });
    const hard = app.note({ title: 'Mitochondria' });
    saveRating(app.db, app.userId, shelved, 'Hard', { kind: 'recall' }, settings, at(10, 26, 9));
    saveRating(app.db, app.userId, hard, 'Hard', { kind: 'recall' }, settings, at(10, 26, 10));
    archive(verbs, at(10, 26, 11));
    const view = app.open('/');

    const found = await screen.findByRole('region', { name: 'Notes you found hard' });
    await waitFor(() =>
      expect(within(found).getAllByRole('listitem').map((row) => row.textContent)).toEqual([expect.stringContaining('Mitochondria')]),
    );

    act(() => void view.router.navigate(`/revision/session?notes=${shelved}`));
    await waitFor(() => expect(view.path()).toBe('/revision'));
  });
});
