import { createDocument, deleteDocument, getDocument, syncContent } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { contentServer, serverRequest } from '@memorylab/storage/test/contentServer';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';

// Local times. Months count from 0, so 10 is November; 26 November 2026 is a Thursday.
const at = (day: number, hours = 9) => new Date(2026, 10, day, hours);
const now = at(26, 15);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});

afterEach(() => {
  vi.useRealTimers();
});

type App = ReturnType<typeof revisionApp>;

/** Seeds a note as if written at `time`, due a week after `now` unless its review data says otherwise. */
function noteAt(app: App, time: Date, fields: Record<string, unknown>) {
  vi.setSystemTime(time);
  try {
    return app.note({ reviewData: { nextReviewDate: at(33).toISOString() }, ...fields });
  } finally {
    vi.setSystemTime(now);
  }
}

const table = () => screen.findByRole('table', { name: 'Notes' });

async function rowTitles() {
  const rows = within(await table()).getAllByRole('row').slice(1);
  return rows.map((row) => within(row).getByRole('link').querySelector('.all-notes-title')!.textContent);
}

const tab = (name: string | RegExp) => screen.findByRole('tab', { name });

const toolbar = () => screen.findByRole('toolbar', { name: 'Selected notes' });

async function select(user: ReturnType<typeof userEvent.setup>, ...titles: string[]) {
  for (const title of titles) await user.click(await screen.findByRole('checkbox', { name: `Select ${title}` }));
}

async function selectAll(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('checkbox', { name: 'Select all' }));
}

const pendingPush = (app: App, id: string) =>
  app.db
    .select({ pendingPush: content.pendingPush })
    .from(content)
    .where(and(eq(content.userId, app.userId), eq(content.id, id)))
    .get()?.pendingPush;

/** Notes 1 to `count`, titled "Note 1" and so on, in no deck. */
function manyNotes(app: App, count: number) {
  return Array.from({ length: count }, (_, i) => app.note({ id: `n${i + 1}`, title: `Note ${i + 1}`, tags: ['Bulk'] }));
}

/** Makes SQLite refuse to change this note, as a full disk would, so a write that reaches it fails part way. */
function failOn(app: App, id: string) {
  app.db.run(
    sql.raw(`create trigger "refuse_${id}" before update on content when new.id = '${id}' begin select raise(abort, 'disk I/O error'); end`),
  );
}

describe('All notes', () => {
  it('lists every note not archived, newest first, with its deck, cards and the day it was written', async () => {
    const app = revisionApp();
    const cells = app.deck('Cell Biology', { customization: { color: '#9CC3A3' } });
    const shelved = app.deck('Shelved', { isArchived: true });
    noteAt(app, at(12), { title: 'ATP yield', content: '**Roughly** 30–32 ATP, see [[n9|glycolysis]].', topicId: cells, flashcard: { front: 'ATP?', back: '30' } });
    noteAt(app, at(25), { title: 'Sleep', content: 'Adenosine builds up.', cloze: { text: 'Caffeine blocks {{adenosine}}.' } });
    noteAt(app, at(26), { title: 'Ser vs estar', topicId: shelved, flashcard: { front: 'a', back: 'b' }, cloze: { text: '{{ser}}' } });
    noteAt(app, at(20), { title: 'Gone', isArchived: true });
    app.open('/notes');

    expect(await rowTitles()).toEqual(['Ser vs estar', 'Sleep', 'ATP yield']);
    expect(screen.getByRole('heading', { level: 1, name: 'All notes' })).toBeInTheDocument();
    expect(screen.getByText('3 notes in 2 decks')).toBeInTheDocument();
    const rows = within(await table()).getAllByRole('row').slice(1);
    expect(rows.map((row) => [...row.querySelectorAll('td')].slice(1).map((cell) => cell.textContent))).toEqual([
      ['Ser vs estar' + 'What it says.', 'Shelved', 'Flashcard · Cloze', 'Today'],
      ['Sleep' + 'Adenosine builds up.', 'Ungrouped', 'Cloze', 'Yesterday'],
      ['ATP yield' + 'Roughly 30–32 ATP, see glycolysis.', 'Cell Biology', 'Flashcard', '12 Nov'],
    ]);
    expect(rows[2]!.querySelector('.all-notes-swatch')).toHaveStyle({ backgroundColor: '#9CC3A3' });
  });

  it('previews each note as its own screen shows it, wherever the preview is cut', async () => {
    const app = revisionApp();
    const id = 'f7a3b2c1-4a5b-4c6d-8e9f-123456789abc';
    noteAt(app, at(5), { title: 'Pasted', content: '\\- bullet\\_b with snake\\_case\n\n\\# x is a hash\n\n4 \\= 24\n\n\\<b>tags\\</b>' });
    noteAt(app, at(4), { title: 'Unmarked', content: 'snake_case in *a* word' });
    noteAt(app, at(3), { title: 'Cut in an id', content: `${'word '.repeat(45)}[[${id}|Glycolysis]]` });
    noteAt(app, at(2), { title: 'Cut in a name', content: `${'word '.repeat(38)}[[${id}|Glycolysis and the rest of respiration]]` });
    noteAt(app, at(1), { title: 'Tabled', content: `| War | Note |\n| --- | --- |\n| First | [[${id}\\|Rome]] |` });
    noteAt(app, new Date(at(1).getTime() - 1), { title: 'Cut in a table', content: `| War | Note |\n| --- | --- |\n| ${'word '.repeat(31)}| [[${id}\\|Rome and the rest of the wars]] |` });
    noteAt(app, new Date(at(1).getTime() - 2), { title: 'Formulas', content: 'Inline $E = mc^2$ and $\\sqrt{x}$, for $5 to $10' });
    app.open('/notes');
    await table();

    const preview = (title: string) =>
      screen.getByRole('checkbox', { name: `Select ${title}` }).closest('tr')!.querySelector('.all-notes-snippet')!.textContent;
    expect(preview('Pasted')).toBe('- bullet_b with snake_case # x is a hash 4 = 24 <b>tags</b>');
    expect(preview('Unmarked')).toBe('snake_case in a word');
    expect(preview('Tabled')).toBe('War Note First Rome');
    expect(preview('Cut in a table')).toMatch(/^War Note word .*word Rome[a-z ]*$/);
    expect(preview('Formulas')).toBe('Inline E = mc^2 and \\sqrt{x}, for $5 to $10');
    expect(preview('Cut in an id')).toBe('word '.repeat(45).trim());
    expect(preview('Cut in a name')).toMatch(/word Glyco[a-z ]*$/);
  });

  it('opens a note from its title', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ id: 'n1', title: 'Mitochondria' });
    const { path } = app.open('/notes');

    await user.click(await screen.findByRole('link', { name: /Mitochondria/ }));

    expect(path()).toBe('/notes/n1');
  });

  it('shows only the notes whose title or text holds what is typed in Filter notes, in any case', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    noteAt(app, at(1), { title: 'Mitochondria', content: 'The powerhouse.' });
    noteAt(app, at(2), { title: 'Sleep', content: 'Adenosine and the POWER nap.' });
    noteAt(app, at(3), { title: 'Verbs', content: 'Ser and estar.' });
    app.open('/notes');
    await table();

    await user.type(screen.getByRole('searchbox', { name: 'Filter notes' }), 'power');

    await waitFor(async () => expect(await rowTitles()).toEqual(['Sleep', 'Mitochondria']));
  });

  it('keeps the notes that hold every word typed in Filter notes, in any order, with either apostrophe', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    noteAt(app, at(1), { title: 'Working memory', content: 'A few seconds.' });
    noteAt(app, at(2), { title: 'Memory', content: 'Baddeley’s working model.' });
    noteAt(app, at(3), { title: 'Working hours', content: 'Nine to five.' });
    app.open('/notes');
    await table();
    const filter = screen.getByRole('searchbox', { name: 'Filter notes' });

    await user.type(filter, 'memory working');
    await waitFor(async () => expect(await rowTitles()).toEqual(['Memory', 'Working memory']));

    await user.clear(filter);
    await user.type(filter, "baddeley's");
    await waitFor(async () => expect(await rowTitles()).toEqual(['Memory']));
  });
});

describe("All notes' tag filter", () => {
  function seedTags() {
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    noteAt(app, at(1), { title: 'Krebs cycle', topicId: cells, tags: ['exam', 'energy'] });
    noteAt(app, at(2), { title: 'Glycolysis', tags: ['Exam'], flashcard: { front: 'a', back: 'b' } });
    noteAt(app, at(3), { title: 'Mitosis', tags: ['exam'] });
    noteAt(app, at(4), { title: 'Sleep', tags: ['health'] });
    noteAt(app, at(5), { title: 'Verbs' });
    noteAt(app, at(6), { title: 'Old', tags: ['exam', 'shelved'], isArchived: true });
    return app;
  }

  const filterButton = (name: string) => screen.findByRole('button', { name });

  it('lists the tags of the notes listed with how many have each, and narrows to the one picked, in any case', async () => {
    const user = userEvent.setup();
    const { path } = seedTags().open('/notes');

    await user.click(await filterButton('Filter by tag'));
    const picker = within(await screen.findByRole('dialog', { name: 'Filter by tag' }));
    expect(picker.getAllByRole('option').map((option) => option.textContent)).toEqual(['#exam3', '#energy1', '#health1']);
    await user.click(picker.getByRole('option', { name: /^#exam/ }));

    await waitFor(async () => expect(await rowTitles()).toEqual(['Mitosis', 'Glycolysis', 'Krebs cycle']));
    expect(path()).toBe('/notes?tag=exam');
    expect(await tab('All 3')).toBeInTheDocument();

    await user.click(await filterButton('Clear tag filter'));
    await waitFor(async () => expect(await rowTitles()).toHaveLength(5));
    expect(path()).toBe('/notes');
  });

  it('narrows together with the other filters and the text typed', async () => {
    const user = userEvent.setup();
    const { path } = seedTags().open('/notes?tag=exam');

    await user.click(await tab('Ungrouped 2'));
    expect(await rowTitles()).toEqual(['Mitosis', 'Glycolysis']);
    expect(path()).toBe('/notes?tag=exam&filter=ungrouped');
    await user.type(screen.getByRole('searchbox', { name: 'Filter notes' }), 'glyc');

    await waitFor(async () => expect(await rowTitles()).toEqual(['Glycolysis']));
    expect(await tab('Ungrouped 1')).toBeInTheDocument();
    expect(await filterButton('Filter by tag: exam')).toBeInTheDocument();
  });

  it('says when no note listed has the tag, and what was typed as well', async () => {
    const user = userEvent.setup();
    seedTags().open('/notes?tag=shelved');

    expect(await within(await table()).findByText('No notes here have #shelved.')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Filter notes' }), 'sleep');
    expect(await within(await table()).findByText('Nothing with #shelved matches “sleep”')).toBeInTheDocument();
  });

  it('keeps the text typed when the tag already picked is picked again', async () => {
    const user = userEvent.setup();
    seedTags().open('/notes?tag=exam');
    await user.type(await screen.findByRole('searchbox', { name: 'Filter notes' }), 'glyc');
    await waitFor(async () => expect(await rowTitles()).toEqual(['Glycolysis']));

    await user.click(await filterButton('Filter by tag: exam'));
    await user.click(within(await screen.findByRole('dialog', { name: 'Filter by tag' })).getByRole('option', { name: /^#exam/ }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filter by tag' })).not.toBeInTheDocument());
    expect(screen.getByRole('searchbox', { name: 'Filter notes' })).toHaveValue('glyc');
    expect(await rowTitles()).toEqual(['Glycolysis']);
  });

  it('tells a tag stored with a space after it from the one without', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    noteAt(app, at(1), { title: 'Plain', tags: ['exam'] });
    noteAt(app, at(2), { title: 'Spaced', tags: ['exam '] });
    app.open('/notes');

    await user.click(await filterButton('Filter by tag'));
    const picker = within(await screen.findByRole('dialog', { name: 'Filter by tag' }));
    await user.click(picker.getAllByRole('option').find((option) => option.textContent === '#exam 1')!);

    await waitFor(async () => expect(await rowTitles()).toEqual(['Spaced']));
  });

  it('lists a note whose tags another app stored as something else than a list, taking no tag from them', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const odd = [true, 3, '[exam]', '["exam"]', { exam: true }, null, ['exam', 7]];
    odd.forEach((tags, index) => noteAt(app, at(index + 1), { title: `Note ${index + 1}`, tags }));
    app.open('/notes');

    expect(await rowTitles()).toHaveLength(odd.length);
    await user.click(await filterButton('Filter by tag'));
    const picker = within(await screen.findByRole('dialog', { name: 'Filter by tag' }));
    expect(picker.getAllByRole('option').map((option) => option.textContent)).toEqual(['#exam1']);
  });

  it.each(['#exam', 'exam'])('finds the notes with a tag when Filter notes holds %s', async (typed) => {
    const user = userEvent.setup();
    seedTags().open('/notes');
    await table();

    await user.type(screen.getByRole('searchbox', { name: 'Filter notes' }), typed);

    await waitFor(async () => expect(await rowTitles()).toEqual(['Mitosis', 'Glycolysis', 'Krebs cycle']));
  });
});

describe('All notes with nothing to list', () => {
  const message = async () => within(await table()).getAllByRole('row').slice(1).map((row) => row.textContent);

  it.each([
    ['/notes', 'All 0'],
    ['/notes?filter=ungrouped', 'Ungrouped 0'],
    ['/notes?filter=due', 'Due 0'],
    ['/notes?filter=no-cards', 'No cards 0'],
  ])('names the text typed in Filter notes when no note at %s holds it', async (url, none) => {
    const user = userEvent.setup();
    const app = revisionApp();
    noteAt(app, at(1), { title: 'Sleep', reviewData: { nextReviewDate: at(25).toISOString() } });
    app.open(url);
    expect(await rowTitles()).toEqual(['Sleep']);

    await user.type(screen.getByRole('searchbox', { name: 'Filter notes' }), ' #exam ');

    await tab(none);
    expect(await message()).toEqual(['Nothing matches “#exam”']);
    expect(await table()).toHaveAttribute('aria-rowcount', String(within(await table()).getAllByRole('row').length));
  });

  it.each([
    ['/notes?filter=ungrouped', 'Every note is in a deck.'],
    ['/notes?filter=due', 'No notes are due today.'],
    ['/notes?filter=no-cards', 'Every note has a card.'],
  ])("says at %s, once the text is cleared, that %s", async (url, says) => {
    const user = userEvent.setup();
    const app = revisionApp();
    noteAt(app, at(1), { title: 'Sleep', topicId: app.deck('Cell Biology'), flashcard: { front: 'a', back: 'b' } });
    app.open(url);
    const typed = await screen.findByRole('searchbox', { name: 'Filter notes' });
    await user.type(typed, 'power');
    await waitFor(async () => expect(await message()).toEqual(['Nothing matches “power”']));

    await user.clear(typed);

    await waitFor(async () => expect(await message()).toEqual([says]));
  });
});

describe("All notes' filters", () => {
  function seedFilters() {
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    const gone = app.deck('Gone');
    const shelved = app.deck('Shelved', { isArchived: true });
    const topic = app.topic('Biology');
    noteAt(app, at(1), { title: 'Loose', reviewData: { nextReviewDate: at(25).toISOString() } });
    noteAt(app, at(2), { title: 'Null deck', topicId: null, flashcard: { front: 'a', back: 'b' } });
    noteAt(app, at(3), { title: 'Deck deleted', topicId: gone });
    noteAt(app, at(4), { title: 'Names a topic', topicId: topic });
    noteAt(app, at(5), { title: 'In a deck', topicId: cells, reviewData: { nextReviewDate: at(26, 23).toISOString() } });
    noteAt(app, at(6), { title: 'In an archived deck', topicId: shelved, reviewData: { nextReviewDate: at(25).toISOString() } });
    noteAt(app, at(7), { title: 'Due tomorrow', topicId: cells, cloze: { text: '{{x}}' }, reviewData: { nextReviewDate: at(27, 1).toISOString() } });
    noteAt(app, at(8), { title: 'Archived', isArchived: true });
    deleteDocument(app.db, app.userId, gone);
    return app;
  }

  it('opens on Ungrouped from the URL, listing the notes whose deck id names no deck, archived or not', async () => {
    const app = seedFilters();
    app.open('/notes?filter=ungrouped');

    expect(await tab('Ungrouped 4')).toHaveAttribute('aria-selected', 'true');
    expect(await rowTitles()).toEqual(['Names a topic', 'Deck deleted', 'Null deck', 'Loose']);
  });

  it("counts Ungrouped as Home does, from Home's link", async () => {
    const user = userEvent.setup();
    const app = seedFilters();
    const { path } = app.open('/');

    const link = await screen.findByRole('link', { name: /notes aren’t in a deck yet/ });
    const homeCount = /(\d+) notes aren’t/.exec(link.textContent!)![1];
    await user.click(link);

    expect(path()).toBe('/notes?filter=ungrouped');
    expect(await tab(`Ungrouped ${homeCount}`)).toHaveAttribute('aria-selected', 'true');
    expect(within(await table()).getAllByRole('row').slice(1)).toHaveLength(Number(homeCount));
  });

  it("counts Ungrouped as the sidebar's Not in a deck row does, and opens it from there", async () => {
    const user = userEvent.setup();
    const app = seedFilters();
    const { path } = app.open('/notes');
    await table();

    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /Not in a deck/ }));

    expect(path()).toBe('/notes?filter=ungrouped');
    expect(await tab('Ungrouped 4')).toHaveAttribute('aria-selected', 'true');
  });

  it("lists under Due the notes due by the end of today, as Home counts them, and under No cards those without a card", async () => {
    const user = userEvent.setup();
    const app = seedFilters();
    const { path } = app.open('/notes');

    await user.click(await tab('Due 2'));
    expect(path()).toBe('/notes?filter=due');
    expect(await rowTitles()).toEqual(['In a deck', 'Loose']);

    await user.click(await tab('No cards 5'));
    expect(path()).toBe('/notes?filter=no-cards');
    expect(await rowTitles()).toEqual(['In an archived deck', 'In a deck', 'Names a topic', 'Deck deleted', 'Loose']);

    await user.click(await tab('All 7'));
    expect(path()).toBe('/notes');
  });
});

describe('the actions on a selection', () => {
  it('can all be pressed as soon as a note is selected, however slow the next read is', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ title: 'Mitochondria', tags: ['cells'] });
    app.open('/notes');
    await table();
    const release = (['decks', 'topics', 'tags'] as const).map((name) => app.holdReads(name));

    await select(user, 'Mitochondria');

    for (const button of within(await toolbar()).getAllByRole('button')) expect(button).toBeEnabled();
    await user.click(within(await toolbar()).getByRole('button', { name: 'Add tag' }));
    expect(await screen.findByRole('combobox', { name: 'Tag' })).toHaveFocus();
    for (const each of release) each();
  });
});

describe('Add tag on a selection', () => {
  it('adds the tag to each selected note, skipping one that has it in any case', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cased = noteAt(app, at(1), { title: 'Cased', tags: ['Biology'] });
    const lower = noteAt(app, at(2), { title: 'Lower', tags: ['biology'] });
    const bare = noteAt(app, at(3), { title: 'Bare', tags: ['cells'] });
    const untouched = noteAt(app, at(4), { title: 'Untouched' });
    await syncContent(app.db, app.userId, serverRequest(() => contentServer(app.userId)));
    app.open('/notes');

    await select(user, 'Cased', 'Lower', 'Bare');
    await user.click(within(await toolbar()).getByRole('button', { name: 'Add tag' }));
    const picker = await screen.findByRole('dialog', { name: 'Add tag' });
    await user.type(within(picker).getByRole('combobox', { name: 'Tag' }), 'biology');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(app.stored(bare)?.tags).toEqual(['cells', 'Biology']));
    expect(app.stored(cased)?.tags).toEqual(['Biology']);
    expect(app.stored(lower)?.tags).toEqual(['biology']);
    expect([cased, lower, bare, untouched].map((id) => pendingPush(app, id))).toEqual([false, false, true, false]);
  });

  it('adds a new tag as typed, trimmed', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Mitochondria' });
    app.open('/notes');

    await select(user, 'Mitochondria');
    await user.click(within(await toolbar()).getByRole('button', { name: 'Add tag' }));
    const picker = await screen.findByRole('dialog', { name: 'Add tag' });
    await user.type(within(picker).getByRole('combobox', { name: 'Tag' }), '  Krebs Cycle ');
    await user.click(within(picker).getByRole('option', { name: 'Create tag “Krebs Cycle”' }));

    await waitFor(() => expect(app.stored(id)?.tags).toEqual(['Krebs Cycle']));
  });
});

describe('Move to deck on a selection', () => {
  it('moves the selected notes, which then leave Ungrouped', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    app.deck('Spanish');
    const a = noteAt(app, at(1), { title: 'ATP' });
    const b = noteAt(app, at(2), { title: 'Krebs' });
    const c = noteAt(app, at(3), { title: 'Ser' });
    app.open('/notes?filter=ungrouped');

    await select(user, 'ATP', 'Krebs');
    await user.click(within(await toolbar()).getByRole('button', { name: 'Move to deck' }));
    const picker = await screen.findByRole('dialog', { name: 'Move to deck' });
    expect(within(picker).getAllByRole('option').map((option) => option.textContent)).toEqual(['Ungrouped', 'Cell Biology', 'Spanish']);
    await user.click(within(picker).getByRole('option', { name: 'Cell Biology' }));

    await waitFor(async () => expect(await rowTitles()).toEqual(['Ser']));
    expect([a, b, c].map((id) => app.stored(id)?.topicId)).toEqual([cells, cells, null]);
    expect(await tab('Ungrouped 1')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Selected notes' })).toBeNull();
  });
});

describe('Archive on a selection', () => {
  it('archives the selected notes and offers Undo, which brings them back', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = noteAt(app, at(1), { title: 'ATP' });
    const b = noteAt(app, at(2), { title: 'Krebs' });
    noteAt(app, at(3), { title: 'Ser' });
    app.open('/notes');

    await select(user, 'ATP', 'Krebs');
    await user.click(within(await toolbar()).getByRole('button', { name: 'Archive' }));

    await waitFor(async () => expect(await rowTitles()).toEqual(['Ser']));
    expect([a, b].map((id) => app.stored(id)?.isArchived)).toEqual([true, true]);
    expect(await screen.findByText('2 notes archived.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(async () => expect(await rowTitles()).toEqual(['Ser', 'Krebs', 'ATP']));
    expect([a, b].map((id) => app.stored(id)?.isArchived)).toEqual([false, false]);
  });
});

describe('Delete on a selection', () => {
  it('asks first, naming how many, and changes nothing when cancelled', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = noteAt(app, at(1), { title: 'ATP' });
    const b = noteAt(app, at(2), { title: 'Krebs' });
    app.open('/notes');

    await select(user, 'ATP', 'Krebs');
    await user.click(within(await toolbar()).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete 2 notes?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(await rowTitles()).toEqual(['Krebs', 'ATP']);
    expect([a, b].map((id) => app.stored(id)?.title)).toEqual(['ATP', 'Krebs']);
  });

  it('deletes the notes so the deletion syncs to other devices', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const server = contentServer(app.userId);
    const a = noteAt(app, at(1), { title: 'ATP' });
    const b = noteAt(app, at(2), { title: 'Krebs' });
    const kept = noteAt(app, at(3), { title: 'Ser' });
    await syncContent(app.db, app.userId, serverRequest(() => server));
    app.open('/notes');

    await select(user, 'ATP', 'Krebs');
    await user.click(within(await toolbar()).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete 2 notes?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete 2 notes' }));

    await waitFor(async () => expect(await rowTitles()).toEqual(['Ser']));
    await syncContent(app.db, app.userId, serverRequest(() => server));
    expect([a, b, kept].map((id) => server.get(id)?._deleted)).toEqual([true, true, false]);
  });
});

describe('an action on 500 notes', () => {
  const actions = {
    'Add tag': async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(within(await toolbar()).getByRole('button', { name: 'Add tag' }));
      const picker = await screen.findByRole('dialog', { name: 'Add tag' });
      await user.type(within(picker).getByRole('combobox', { name: 'Tag' }), 'Biology');
      await user.click(within(picker).getByRole('option', { name: 'Create tag “Biology”' }));
    },
    'Move to deck': async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(within(await toolbar()).getByRole('button', { name: 'Move to deck' }));
      const picker = await screen.findByRole('dialog', { name: 'Move to deck' });
      await user.click(within(picker).getByRole('option', { name: 'Cell Biology' }));
    },
    Archive: async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(within(await toolbar()).getByRole('button', { name: 'Archive' }));
    },
    Delete: async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(within(await toolbar()).getByRole('button', { name: 'Delete' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Delete 500 notes?' });
      await user.click(within(dialog).getByRole('button', { name: 'Delete 500 notes' }));
    },
  };

  type Stored = Record<string, unknown> | undefined;
  const applied: Record<keyof typeof actions, (doc: Stored, deckId: string) => boolean> = {
    'Add tag': (doc) => JSON.stringify(doc?.tags) === JSON.stringify(['Bulk', 'Biology']),
    'Move to deck': (doc, deckId) => doc?.topicId === deckId,
    Archive: (doc) => doc?.isArchived === true,
    Delete: (doc) => doc?._deleted === true,
  };

  const storedWithDeleted = (app: App, id: string) =>
    app.db.select({ document: content.document }).from(content).where(and(eq(content.userId, app.userId), eq(content.id, id))).get()
      ?.document;

  it.each(Object.keys(actions) as (keyof typeof actions)[])('%s changes none of them when one fails', async (action) => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    const ids = manyNotes(app, 500);
    failOn(app, 'n250');
    app.open('/notes');

    await selectAll(user);
    expect(within(await toolbar()).getByText('500 notes selected')).toBeInTheDocument();
    await actions[action](user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was changed');
    expect(ids.filter((id) => applied[action](storedWithDeleted(app, id), cells))).toEqual([]);
    expect(within(await toolbar()).getByText('500 notes selected')).toBeInTheDocument();
  });

  it.each(Object.keys(actions) as (keyof typeof actions)[])('%s changes all of them, and a sync pushes them all', async (action) => {
    const user = userEvent.setup();
    const app = revisionApp();
    const server = contentServer(app.userId);
    const cells = app.deck('Cell Biology');
    const ids = manyNotes(app, 500);
    await syncContent(app.db, app.userId, serverRequest(() => server));
    app.open('/notes');

    await selectAll(user);
    await actions[action](user);

    await waitFor(() => expect(ids.filter((id) => !applied[action](storedWithDeleted(app, id), cells))).toEqual([]), {
      timeout: 5000,
    });
    await syncContent(app.db, app.userId, serverRequest(() => server));
    expect(ids.filter((id) => !applied[action](server.get(id), cells))).toEqual([]);
  });
});

describe('the selection', () => {
  it('selects every note listed from Select all, and clears from Clear selection', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.deck('Cell Biology');
    noteAt(app, at(1), { title: 'ATP' });
    noteAt(app, at(2), { title: 'Krebs' });
    app.open('/notes');

    await selectAll(user);
    expect(within(await toolbar()).getByText('2 notes selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select ATP' })).toBeChecked();

    await user.click(within(await toolbar()).getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByRole('toolbar', { name: 'Selected notes' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Select ATP' })).not.toBeChecked();
  });

  it('loses a note archived or deleted in another tab, and the action counts only what is left', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = noteAt(app, at(1), { title: 'ATP' });
    const b = noteAt(app, at(2), { title: 'Krebs' });
    const c = noteAt(app, at(3), { title: 'Ser' });
    noteAt(app, at(4), { title: 'Estar' });
    app.open('/notes');
    await select(user, 'ATP', 'Krebs', 'Ser');
    expect(within(await toolbar()).getByText('3 notes selected')).toBeInTheDocument();

    await app.storage.write('archiveNote', app.userId, a);
    await app.storage.write('deleteDocument', app.userId, b);

    await waitFor(async () => expect(within(await toolbar()).getByText('1 note selected')).toBeInTheDocument());
    await user.click(within(await toolbar()).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alertdialog', { name: 'Delete 1 note?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete 1 note' }));

    await waitFor(async () => expect(await rowTitles()).toEqual(['Estar']));
    expect(getDocument(app.db, app.userId, a)?.isArchived).toBe(true);
    expect(app.stored(c)).toBeUndefined();
  });

  it('loses a note that leaves the filter after a write in another tab', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    const a = noteAt(app, at(1), { title: 'ATP' });
    noteAt(app, at(2), { title: 'Krebs' });
    app.open('/notes?filter=ungrouped');
    await select(user, 'ATP', 'Krebs');

    await app.storage.write('updateDocument', app.userId, a, { topicId: cells });

    await waitFor(async () => expect(within(await toolbar()).getByText('1 note selected')).toBeInTheDocument());
  });
});

describe('All notes on a failed read', () => {
  it('says it could not read your notes', async () => {
    const app = revisionApp();
    createDocument(app.db, { id: 'n1', userId: app.userId, contentType: 'note', title: 'ATP' });
    app.refuse('disk I/O error');
    app.open('/notes');

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t read your notes.');
  });

  it('says it could not filter your notes, and acts on none of the notes it still shows', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    noteAt(app, at(1), { title: 'Mitochondria', content: 'The powerhouse.' });
    noteAt(app, at(2), { title: 'Sleep', content: 'Adenosine.' });
    const read = app.storage.read;
    app.storage.read = ((name, ...args) =>
      name === 'noteIdsMatching' ? Promise.reject(new Error('disk I/O error')) : read(name, ...args)) as typeof read;
    app.open('/notes');
    await table();

    await user.type(screen.getByRole('searchbox', { name: 'Filter notes' }), 'power');

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t filter your notes.');
    await select(user, 'Sleep');
    for (const name of ['Move to deck', 'Add tag', 'Archive', 'Delete']) {
      expect(within(await toolbar()).getByRole('button', { name })).toBeDisabled();
    }
  });

  it('keeps listing every note when the first text typed cannot be matched', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    noteAt(app, at(1), { title: 'Mitochondria', content: 'The powerhouse.' });
    noteAt(app, at(2), { title: 'Sleep', content: 'Adenosine.' });
    app.open('/notes');
    expect(await rowTitles()).toEqual(['Sleep', 'Mitochondria']);
    const read = app.storage.read;
    app.storage.read = ((name, ...args) =>
      name === 'noteIdsMatching' && args[1] ? Promise.reject(new Error('disk I/O error')) : read(name, ...args)) as typeof read;

    await user.type(screen.getByRole('searchbox', { name: 'Filter notes' }), 'power');

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t filter your notes.');
    expect(await rowTitles()).toEqual(['Sleep', 'Mitochondria']);
  });

  it('closes Delete, deleting nothing, when the text filter fails to read again while it is open', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = noteAt(app, at(1), { title: 'Mitochondria', content: 'The powerhouse.' });
    noteAt(app, at(2), { title: 'Sleep', content: 'Adenosine.' });
    app.open('/notes');
    await user.type(await screen.findByRole('searchbox', { name: 'Filter notes' }), 'power');
    await waitFor(async () => expect(await rowTitles()).toEqual(['Mitochondria']));
    await select(user, 'Mitochondria');
    await user.click(within(await toolbar()).getByRole('button', { name: 'Delete' }));
    await screen.findByRole('alertdialog', { name: 'Delete 1 note?' });

    const read = app.storage.read;
    app.storage.read = ((name, ...args) =>
      name === 'noteIdsMatching' ? Promise.reject(new Error('disk I/O error')) : read(name, ...args)) as typeof read;
    await app.storage.write('createNote', app.userId, 'other', { title: 'Written elsewhere', content: '' });

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(app.stored(id)?.title).toBe('Mitochondria');
  });
});

describe('an action that fails after the selection is cleared', () => {
  it('still says it failed', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = noteAt(app, at(1), { title: 'ATP' });
    failOn(app, id);
    app.open('/notes');
    await select(user, 'ATP');
    const release = app.hold();

    await user.click(within(await toolbar()).getByRole('button', { name: 'Archive' }));
    await user.click(within(await toolbar()).getByRole('button', { name: 'Clear selection' }));
    release();

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t archive those notes. Nothing was changed.');
    expect(app.stored(id)?.isArchived).toBe(false);
  });
});
