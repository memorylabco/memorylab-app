import { AppState, type AppStateStatus } from 'react-native';
import { act, fireEvent, renderRouter, screen, within } from './test/router';

import { clearSession, saveSession } from './auth/session';
import {
  changeSettings,
  createDocument,
  deleteDocument,
  documentsToPush,
  getDocument,
  saveRating,
  updateDocument,
  type NewDocument,
} from '@memorylab/storage';
import { schedulingSettings } from '@memorylab/core';
import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { acceptIdToken, user } from './test/fakes';
import { scrollToEnd } from './test/scroll';
import { signedIn, syncedBefore } from './test/signedIn';
import { restoreTimeZone, setTimeZone } from './test/timeZone';

const otherUser = 'uid-2';

beforeEach(async () => {
  jest.useFakeTimers();
  acceptIdToken('stored-id-token');
  const db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  restoreTimeZone();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

async function seed(...docs: NewDocument[]) {
  const db = await openAppDatabase();
  for (const doc of docs) createDocument(db, doc);
}

function note(id: string, title: string, fields: Record<string, unknown> = {}): NewDocument {
  return { id, userId: user.id, contentType: 'note', title, content: '', topicId: null, ...fields };
}

function deck(id: string, title: string): NewDocument {
  return { id, userId: user.id, contentType: 'deck', title };
}

const searchBox = () => screen.getByLabelText('Search notes');
const result = (title: string) => screen.queryByRole('link', { name: title });

const pause = 200;

const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

async function type(text: string) {
  await fireEvent.changeText(searchBox(), text);
}

async function search(text: string) {
  await type(text);
  await wait(pause);
}

describe('search', () => {
  beforeEach(() =>
    seed(
      deck('cell', 'Cell Biology'),
      note('structure', 'Mitochondria — structure', { topicId: 'cell', content: 'Two membranes.' }),
      note('respiration', 'Cellular respiration', { topicId: 'cell', content: 'The rest happens in the mitochondria.' }),
      note('mitosis', 'Mitosis vs meiosis', { content: 'Two identical cells vs four gametes.' }),
      note('cap', 'CAP theorem', { content: 'Pick two of consistency, availability, partition tolerance.' }),
    ),
  );

  test('finds notes by title and by content, as the user types', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByText('Notes · 3')).toBeVisible();
    expect(result('Mitochondria — structure')).toBeVisible();
    expect(result('Cellular respiration')).toBeVisible();
    expect(result('Mitosis vs meiosis')).toBeVisible();
    expect(result('CAP theorem')).toBeNull();

    await search('mitos');

    expect(await screen.findByText('Notes · 1')).toBeVisible();
    expect(result('Mitosis vs meiosis')).toBeVisible();
    expect(result('Cellular respiration')).toBeNull();
  });

  test('searches once typing pauses, for the last text typed', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await type('mito');
    await wait(pause / 2);
    await type('mitos');
    await wait(pause / 2);

    expect(screen.queryByText(/^Notes ·/)).toBeNull();
    expect(screen.getByText('Search your notes, cards, decks and pages.')).toBeVisible();

    await wait(pause / 2);

    expect(screen.getByText('Notes · 1')).toBeVisible();
    expect(result('Mitosis vs meiosis')).toBeVisible();
  });

  test('keeps the last results while typing goes on, and never shows results for text typed before the last', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('cap');
    expect(screen.getByText('Notes · 1')).toBeVisible();

    await type('mitos');
    await wait(pause / 2);
    await type('mitoc');
    await wait(pause / 2);

    expect(result('CAP theorem')).toBeVisible();
    expect(result('Mitosis vs meiosis')).toBeNull();

    await wait(pause / 2);

    expect(screen.getByText('Notes · 2')).toBeVisible();
    expect(result('Mitochondria — structure')).toBeVisible();
    expect(result('Cellular respiration')).toBeVisible();
    expect(result('Mitosis vs meiosis')).toBeNull();
    expect(result('CAP theorem')).toBeNull();
  });

  test('clearing the field shows at once what search looks through, even before typing pauses', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('mito');

    await type('');

    expect(screen.getByText('Search your notes, cards, decks and pages.')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();

    await type('cap');
    await type('');
    await wait(pause);

    expect(screen.getByText('Search your notes, cards, decks and pages.')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });

  test('finds the notes that hold every word typed, in any order, with either apostrophe', async () => {
    await seed(note('baddeley', 'Baddeley’s model', { content: 'Four parts of working memory.' }));
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mitochondria cellular');
    expect(await screen.findByText('Notes · 1')).toBeVisible();
    expect(result('Cellular respiration')).toBeVisible();

    await search("memory baddeley's");
    expect(result('Baddeley’s model')).toBeVisible();
  });

  test('finds a note by its tag, with or without the #, and says which tag', async () => {
    await seed(note('exam', 'Glycolysis', { topicId: 'cell', tags: ['exam-1', 'energy'] }), note('loose', 'Osmosis', { tags: ['Exam-1'] }));
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('#exam');

    expect(await screen.findByText('Notes · 2')).toBeVisible();
    expect(within(result('Glycolysis')!).getByText('Cell Biology · #exam-1')).toBeVisible();
    expect(within(result('Osmosis')!).getByText('Ungrouped · #Exam-1')).toBeVisible();

    await search('exam-1 glyc');

    expect(await screen.findByText('Notes · 1')).toBeVisible();
    expect(result('Glycolysis')).toBeVisible();
  });

  test('ignores case', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('CONSISTENCY');

    expect(await screen.findByRole('link', { name: 'CAP theorem' })).toBeVisible();
  });

  test('an empty query lists no notes and says what search looks through', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');
    await screen.findByText('Notes · 3');
    await search('  ');

    expect(await screen.findByText('Search your notes, cards, decks and pages.')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });

  test('a query that matches nothing says so', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('photosynthesis');

    expect(await screen.findByText('Nothing matches “photosynthesis”.')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });

  test('a result names its deck, or Ungrouped for a note with no deck', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByRole('link', { name: 'Mitochondria — structure' })).toHaveTextContent(/Cell Biology$/);
    expect(result('Mitosis vs meiosis')).toHaveTextContent(/Ungrouped$/);
  });

  test('a result shows its content as plain text, not markdown', async () => {
    await seed(
      note('markdown', 'Organelles', {
        content: '## Parts\n\n- **Mitochondria** have [two membranes](https://example.com).\n- See [[structure|the structure note]].',
      }),
    );
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('organelles');

    expect(
      await screen.findByText('Parts Mitochondria have two membranes. See the structure note.'),
    ).toBeVisible();
  });

  test('a result shows escaped characters and one-letter italics as the note does', async () => {
    await seed(note('pasted', 'Pasted', { content: '\\- snake\\_case, 4 \\= 24, *ir* plus *a* plus *Voy a estudiar*' }));
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('pasted');

    expect(await screen.findByText('- snake_case, 4 = 24, ir plus a plus Voy a estudiar')).toBeVisible();
  });

  test('pressing a result opens the note', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('cap');
    await fireEvent.press(await screen.findByRole('link', { name: 'CAP theorem' }));

    expect(screen).toHavePathname('/note/cap');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('CAP theorem');
  });

  test('a note with a table or a formula shows as their text, in the search and in All notes', async () => {
    await seed(
      note('wars', 'Wars', { content: '| War | Note |\n| --- | --- |\n| Punic | [[n2\\|Rome]] |' }),
      note('mass', 'Mass', { content: 'Punicum: $E = mc^2$ costs $5' }),
    );
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    expect(await screen.findByText('War Note Punic Rome')).toBeVisible();
    expect(screen.getByText('Punicum: E = mc^2 costs $5')).toBeVisible();

    await fireEvent.press(await screen.findByRole('button', { name: 'Search notes' }));
    await search('punic');

    expect(await screen.findByText(/^War Note/)).toHaveTextContent('War Note Punic Rome');
    expect(screen.getByText(/^(?:Punic)?um: E|^Punicum/)).toHaveTextContent('Punicum: E = mc^2 costs $5');
  });

  test('Cancel goes back to where search was opened from', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Search notes' }));
    expect(screen).toHavePathname('/search');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen).toHavePathname('/all-notes');
  });
});

describe('search for cards and decks', () => {
  const flashcard = 'Flashcard: Why is the inner mitochondrial membrane folded into cristae?';
  const cloze = 'Cloze: The matrix holds the enzymes of the ___ and the mitochondrion’s own ___.';

  beforeEach(() =>
    seed(
      deck('cell', 'Cell Biology'),
      deck('mito-deck', 'Mitochondria'),
      note('structure', 'Mitochondria — structure', { topicId: 'cell', content: 'Two membranes.' }),
      note('cristae', 'Cristae', {
        topicId: 'cell',
        flashcard: { front: 'Why is the inner mitochondrial membrane folded into cristae?', back: 'More surface for ATP synthase' },
      }),
      note('matrix', 'The matrix', {
        topicId: 'cell',
        cloze: { text: 'The matrix holds the enzymes of the {{Krebs cycle}} and the mitochondrion’s own {{DNA}}.' },
      }),
      note('cap', 'CAP theorem', { content: 'Pick two.' }),
    ),
  );

  test('finds flashcards and clozes by their text, and lists them under Cards with their kind', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByText('Cards · 2')).toBeVisible();
    expect(result(flashcard)).toBeVisible();
    expect(result(cloze)).toBeVisible();

    await search('synthase');

    expect(await screen.findByText('Cards · 1')).toBeVisible();
    expect(result(flashcard)).toBeVisible();
    expect(result(cloze)).toBeNull();

    await search('krebs');

    expect(await screen.findByText('Cards · 1')).toBeVisible();
    expect(result(cloze)).toBeVisible();
  });

  test('finds cards and decks by letters outside English, ignoring their case', async () => {
    await seed(
      deck('economics', 'Économie'),
      note('anger', 'Gefühle', { flashcard: { front: 'Was ist Ärger?', back: 'Anger' } }),
      note('school', 'French', { flashcard: { front: 'What is a school?', back: 'Une ÉCOLE' } }),
      note('summer', 'Seasons', { cloze: { text: 'L’{{ÉTÉ}} est chaud' } }),
    );
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('ärger');
    expect(result('Flashcard: Was ist Ärger?')).toBeVisible();

    await search('école');
    expect(result('Flashcard: What is a school?')).toBeVisible();

    await search('été');
    expect(result('Cloze: L’___ est chaud')).toBeVisible();

    await search('économie');
    expect(result('Économie')).toBeVisible();
  });

  test('a blanked formula, or a cloze that is all one blank, shows as a blank', async () => {
    await seed(
      note('half', 'Fractions', { cloze: { text: 'Half is {{$\\frac{1}{2}$}} of one' } }),
      note('whole', 'Halves', { cloze: { text: '{{half}}' } }),
    );
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('half');

    expect(await screen.findByText('Cards · 2')).toBeVisible();
    expect(result('Cloze: Half is ___ of one')).toBeVisible();
    expect(result('Cloze: ___')).toBeVisible();
  });

  test('a % or _ in the query matches only itself in a card', async () => {
    await seed(
      note('percent', 'Percent', { flashcard: { front: 'Is it 100% sure?', back: '' } }),
      note('thousand', 'Thousand', { flashcard: { front: 'Is it 1000 sure?', back: '' } }),
      note('underscore', 'Underscore', { cloze: { text: 'snake_case names {{variables}}' } }),
      note('space', 'Space', { cloze: { text: 'snake case names {{words}}' } }),
    );
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('0%');
    expect(screen.getByText('Cards · 1')).toBeVisible();
    expect(result('Flashcard: Is it 100% sure?')).toBeVisible();

    await search('e_c');
    expect(screen.getByText('Cards · 1')).toBeVisible();
    expect(result('Cloze: snake_case names ___')).toBeVisible();
  });

  test('a note whose flashcard and cloze both match is listed under Cards once for each', async () => {
    await seed(
      note('both', 'Mitosis', {
        flashcard: { front: 'Mitosis makes?', back: 'Two cells' },
        cloze: { text: 'Mitosis makes {{two}} cells' },
      }),
    );
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mitosis makes');

    expect(screen.getByText('Cards · 2')).toBeVisible();
    expect(result('Flashcard: Mitosis makes?')).toBeVisible();
    expect(result('Cloze: Mitosis makes ___ cells')).toBeVisible();
  });

  test('a deck result counts the deck’s live notes, and none of another account’s', async () => {
    await seed(
      deck('genetics', 'Cell genetics'),
      note('genes', 'Genes', { topicId: 'genetics' }),
      note('archived', 'Archived', { topicId: 'cell', isArchived: true }),
      note('deleted', 'Deleted', { topicId: 'cell' }),
      { ...note('theirs', 'Theirs', { topicId: 'cell' }), userId: otherUser },
    );
    deleteDocument(await openAppDatabase(), user.id, 'deleted');
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('cell');

    expect(screen.getByText('Decks · 2')).toBeVisible();
    expect(result('Cell Biology')).toHaveTextContent(/3 notes$/);
    expect(result('Cell genetics')).toHaveTextContent(/1 note$/);

    await search('mitochondria');

    expect(result('Mitochondria')).toHaveTextContent(/0 notes$/);
  });

  test('a flashcard with no front shows its note’s title, as its revision card does, and not its answer', async () => {
    await seed(note('atp', 'ATP synthase', { flashcard: { front: '', back: 'Makes ATP from a proton gradient' } }));
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('proton');

    expect(await screen.findByRole('link', { name: 'Flashcard: ATP synthase' })).toBeVisible();
    expect(screen.queryByText('Makes ATP from a proton gradient')).toBeNull();
  });

  test('finds decks by title, and a deck result opens the deck', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('biology');

    expect(await screen.findByText('Decks · 1')).toBeVisible();
    expect(screen.queryByText(/^Notes ·/)).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: 'Cell Biology' }));

    expect(screen).toHavePathname('/deck/cell');
    expect(await screen.findByRole('header', { name: 'Cell Biology' })).toBeVisible();
  });

  test('the All, Notes, Cards and Decks filters show only that kind of result', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('mito');

    expect(await screen.findByRole('button', { name: 'All' })).toBeSelected();
    expect(screen.getByText('Notes · 1')).toBeVisible();
    expect(screen.getByText('Cards · 2')).toBeVisible();
    expect(screen.getByText('Decks · 1')).toBeVisible();

    await fireEvent.press(screen.getByRole('button', { name: 'Notes' }));
    expect(screen.getByRole('button', { name: 'Notes' })).toBeSelected();
    expect(result('Mitochondria — structure')).toBeVisible();
    expect(result(flashcard)).toBeNull();
    expect(result('Mitochondria')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Cards' }));
    expect(result(flashcard)).toBeVisible();
    expect(result(cloze)).toBeVisible();
    expect(result('Mitochondria — structure')).toBeNull();
    expect(result('Mitochondria')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Decks' }));
    expect(result('Mitochondria')).toBeVisible();
    expect(result('Mitochondria — structure')).toBeNull();
    expect(result(flashcard)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'All' }));
    expect(result('Mitochondria — structure')).toBeVisible();
    expect(result(flashcard)).toBeVisible();
    expect(result('Mitochondria')).toBeVisible();
  });

  test('a filter with no matches says so', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('cap');

    await fireEvent.press(await screen.findByRole('button', { name: 'Cards' }));

    expect(screen.getByText('No cards match “cap”.')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });

  test('a flashcard result opens its revision card, and answering it goes back to search', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Search notes' }));
    await search('cristae');

    await fireEvent.press(await screen.findByRole('link', { name: flashcard }));

    expect(screen).toHavePathname('/revision');
    expect(screen.getByTestId('revision-card')).toHaveTextContent(/^Flashcard.*Why is the inner mitochondrial membrane folded into cristae\?/);
    await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

    expect(screen).toHavePathname('/search');
  });

  test('coming back to search shows its results at once, with a note added meanwhile', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('cristae');
    await fireEvent.press(screen.getByRole('link', { name: flashcard }));

    await seed(note('folds', 'Folds of cristae'));
    await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

    expect(screen).toHavePathname('/search');
    expect(result(flashcard)).toBeVisible();
    expect(result('Folds of cristae')).toBeVisible();
  });

  test('a cloze result opens its revision card as a cloze', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('krebs');

    await fireEvent.press(await screen.findByRole('link', { name: cloze }));

    expect(screen).toHavePathname('/revision');
    expect(screen.getByTestId('revision-card')).toHaveTextContent(/^Cloze/);
    expect(screen.getByRole('button', { name: 'Reveal answers' })).toBeVisible();
  });
});

describe('search for pages, and for what is archived', () => {
  const doc = (...lines: string[]) => ({
    type: 'doc',
    content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  });
  const page = (id: string, title: string, fields: Record<string, unknown> = {}): NewDocument => ({
    id,
    userId: user.id,
    contentType: 'page',
    title,
    content: doc(`Text of ${title}.`),
    ...fields,
  });
  const listed = () => screen.queryAllByRole('link').map((row) => row.props.accessibilityLabel);

  test('finds pages by title and by text, naming the page each is in, and opens one', async () => {
    await seed(
      page('thesis', 'Thesis reading'),
      page('week-3', 'Week 3', { parentId: 'thesis', content: doc('Before.', 'Protons cross the inner membrane.') }),
      page('membranes', 'Membranes'),
      page('html', 'Old page', { content: '<p>A <b>mem</b>brane &amp; its proteins</p>' }),
      { ...page('theirs', 'Membranes of theirs'), userId: otherUser },
    );
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('membrane');

    expect(screen.getByText('Pages · 3')).toBeVisible();
    expect(listed()[0]).toBe('Membranes');
    expect(result('Week 3')).toHaveTextContent(/Protons cross the inner membrane\..*In Thesis reading$/);
    expect(result('Old page')).toHaveTextContent(/A membrane & its proteins/);
    await fireEvent.press(result('Week 3')!);

    expect(screen).toHavePathname('/page/week-3');
    expect(screen.getByText('Protons cross the inner membrane.')).toBeVisible();
  });

  test('Pages has a filter of its own', async () => {
    await seed(page('p', 'Osmosis page'), note('n', 'Osmosis note'));
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('osmosis');

    await fireEvent.press(screen.getByRole('button', { name: 'Pages' }));

    expect(listed()).toEqual(['Osmosis page']);
    await search('nothing here');
    expect(screen.getByText('No pages match “nothing here”.')).toBeVisible();
  });

  test('a page changed since the last search is found by its new text', async () => {
    await seed(page('p', 'Notebook', { content: doc('Meiosis') }));
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('meiosis');
    expect(result('Notebook')).toBeVisible();

    jest.setSystemTime(Date.now() + 1000);
    updateDocument(await openAppDatabase(), user.id, 'p', { content: doc('Mitosis') });
    await search('mitosis');
    expect(result('Notebook')).toBeVisible();
    await search('meiosis');
    expect(result('Notebook')).toBeNull();
  });

  test('finds archived notes, decks and pages, marked Archived, after every match that is not', async () => {
    await seed(
      // The best match of each kind is the archived one.
      note('n-old', 'Krebs', { isArchived: true }),
      note('n-new', 'The cycle', { content: 'Named after Krebs.' }),
      { ...deck('d-old', 'Krebs'), isArchived: true },
      deck('d-new', 'All of Krebs'),
      page('p-old', 'Krebs pages', { isArchived: true }),
      page('p-new', 'Cycles', { content: doc('Krebs again') }),
    );
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('krebs');

    for (const [filter, found] of [
      ['Notes', ['The cycle', 'Krebs, archived']],
      ['Decks', ['All of Krebs', 'Krebs, archived']],
      ['Pages', ['Cycles', 'Krebs pages, archived']],
    ] as const) {
      await fireEvent.press(screen.getByRole('button', { name: filter }));
      expect(listed()).toEqual(found);
      expect(result(found[0])).not.toHaveTextContent(/Archived/);
      expect(result(found[1])).toHaveTextContent(/Archived$/);
    }
    await fireEvent.press(result('Krebs pages, archived')!);
    expect(screen).toHavePathname('/page/p-old');
  });

  test('an archived note is found by its card, as a note, since its card can’t be answered', async () => {
    await seed(note('old', 'Respiration', { isArchived: true, flashcard: { front: 'Where is the citrate made?', back: 'The matrix' } }));
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('citrate');

    expect(screen.queryByText(/^Cards ·/)).toBeNull();
    expect(result('Respiration, archived')).toHaveTextContent(/Where is the citrate made\?/);
  });
});

describe('what search and All notes leave out', () => {
  beforeEach(() =>
    seed(
      note('mine', 'Mitochondria'),
      { ...note('theirs', 'Mitochondria of another account'), userId: otherUser },
      note('archived', 'Mitochondria, archived', { isArchived: true }),
      note('deleted', 'Mitochondria, deleted'),
      note('theirs-card', 'Theirs', { userId: otherUser, flashcard: { front: 'Mitochondria of theirs?', back: '' } }),
      note('archived-card', 'Archived', { isArchived: true, flashcard: { front: 'Mitochondria archived?', back: '' } }),
      note('deleted-card', 'Deleted', { cloze: { text: '{{Mitochondria}} deleted' } }),
      { ...deck('theirs-deck', 'Mitochondria deck of theirs'), userId: otherUser },
      deck('deleted-deck', 'Mitochondria deck, deleted'),
    ).then(async () => {
      const db = await openAppDatabase();
      for (const id of ['deleted', 'deleted-card', 'deleted-deck']) deleteDocument(db, user.id, id);
    }),
  );

  test('search shows only the signed-in user’s notes, and none deleted', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByText('Notes · 3')).toBeVisible();
    expect(result('Mitochondria')).toBeVisible();
    expect(result('Mitochondria, archived, archived')).toBeVisible();
    expect(result('Archived, archived')).toBeVisible();
    expect(result('Mitochondria of another account')).toBeNull();
    expect(result('Mitochondria, deleted')).toBeNull();
  });

  test('search shows only the signed-in user’s cards and decks, none deleted, and no card of an archived note', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByText('Notes · 3')).toBeVisible();
    expect(screen.queryByText(/^Cards ·/)).toBeNull();
    expect(screen.queryByText(/^Decks ·/)).toBeNull();
  });

  test('All notes shows only the signed-in user’s live notes', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    expect(await screen.findByRole('link', { name: 'Mitochondria' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'All · 1' })).toBeVisible();
    expect(result('Mitochondria of another account')).toBeNull();
    expect(result('Mitochondria, archived')).toBeNull();
    expect(result('Mitochondria, deleted')).toBeNull();
  });

  test('another account’s note does not open by its link', async () => {
    await renderRouter('./src/app', { initialUrl: '/note/theirs' });

    expect(await screen.findByText('This note isn’t on this phone.')).toBeVisible();
    expect(screen.queryByText('Mitochondria of another account')).toBeNull();
  });

  test('the other account sees its own note and not this one', async () => {
    await syncedBefore(otherUser);
    await saveSession({
      user: { ...user, id: otherUser },
      idToken: 'other-id-token',
      refreshToken: 'other-refresh-token',
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByRole('link', { name: 'Mitochondria of another account' })).toBeVisible();
    expect(result('Mitochondria')).toBeNull();
  });
});

describe('a card opened from search for a note not yet due', () => {
  const notDue = { easeFactor: 2.5, interval: 30, repetitions: 4, nextReviewDate: '2100-01-01T00:00:00.000Z' };
  const flashcard = 'Flashcard: Why is the inner membrane folded?';

  beforeEach(async () => {
    changeSettings(await openAppDatabase(), user.id, { forgotButton: true });
    await seed(
      note('cristae', 'Cristae', {
        flashcard: { front: 'Why is the inner membrane folded?', back: 'More surface' },
        reviewData: notDue,
      }),
    );
  });

  async function openCard() {
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('inner membrane');
    await fireEvent.press(await screen.findByRole('link', { name: flashcard }));
    await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
  }

  const reviewsToPush = async () =>
    documentsToPush(await openAppDatabase(), user.id).filter((doc) => doc.contentType === 'review');

  test.each(['Forgot', 'Hard', 'Easy'])('answering it %s reschedules the note and saves the review', async (rating) => {
    await openCard();

    await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${rating},`) }));

    expect(screen).toHavePathname('/search');
    const rated = getDocument(await openAppDatabase(), user.id, 'cristae')!;
    expect(rated.reviewData.nextReviewDate).not.toBe(notDue.nextReviewDate);
    expect(await reviewsToPush()).toEqual([expect.objectContaining({ noteId: 'cristae', rating })]);
  });

  test('answering it after another device reviewed it leaves the note as that device left it', async () => {
    await openCard();
    const elsewhere = { ...notDue, interval: 60, nextReviewDate: '2100-03-01T00:00:00.000Z' };
    updateDocument(await openAppDatabase(), user.id, 'cristae', { reviewData: elsewhere });

    await fireEvent.press(screen.getByRole('button', { name: /^Easy,/ }));

    expect(getDocument(await openAppDatabase(), user.id, 'cristae')?.reviewData).toEqual(elsewhere);
    expect(await reviewsToPush()).toEqual([]);
  });

  test('answering it after another device reviewed it to the same next review date leaves that review as it is', async () => {
    await openCard();
    const elsewhere = { ...notDue, repetitions: 5, lastReviewDate: '2099-12-01T00:00:00.000Z' };
    updateDocument(await openAppDatabase(), user.id, 'cristae', { reviewData: elsewhere });

    await fireEvent.press(screen.getByRole('button', { name: /^Easy,/ }));

    expect(getDocument(await openAppDatabase(), user.id, 'cristae')?.reviewData).toEqual(elsewhere);
    expect(await reviewsToPush()).toEqual([]);
  });
});

describe('a note in an archived deck', () => {
  beforeEach(() =>
    seed(
      { ...deck('old', 'Old mitochondria course'), isArchived: true },
      note('paused', 'Mitochondria basics', { topicId: 'old' }),
      note('loose', 'Mitosis vs meiosis'),
    ),
  );

  test('has a card that search opens, and answering it reschedules the note and records the review day', async () => {
    const due = '2020-01-01T00:00:00.000Z';
    await seed(
      note('paused-card', 'Cristae', {
        topicId: 'old',
        flashcard: { front: 'Why is the inner membrane folded?', back: 'More surface' },
        reviewData: { easeFactor: 2.5, interval: 1, repetitions: 1, nextReviewDate: due },
      }),
    );
    await renderRouter('./src/app', { initialUrl: '/search' });
    await search('inner membrane');

    await fireEvent.press(await screen.findByRole('link', { name: 'Flashcard: Why is the inner membrane folded?' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Show answer' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Easy/ }));

    expect(screen).toHavePathname('/search');
    const db = await openAppDatabase();
    expect(getDocument(db, user.id, 'paused-card')?.reviewData.nextReviewDate).not.toBe(due);
    expect(documentsToPush(db, user.id).filter((doc) => doc.contentType === 'reviewDay')).toHaveLength(1);
  });

  test('is found by search, naming its deck, which is found marked as archived', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByRole('link', { name: 'Mitochondria basics' })).toHaveTextContent(/Old mitochondria course$/);
    expect(result('Old mitochondria course, archived')).toHaveTextContent(/1 note · Archived$/);
  });

  test('is listed in All notes, not as Ungrouped, and opens', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    expect(await screen.findByRole('button', { name: 'All · 2' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ungrouped · 1' })).toBeVisible();
    await fireEvent.press(screen.getByRole('link', { name: 'Mitochondria basics' }));

    expect(screen).toHavePathname('/note/paused');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria basics');
  });
});

describe('All notes', () => {
  beforeEach(() =>
    seed(
      deck('cell', 'Cell Biology'),
      deck('gone', 'Deleted deck'),
      note('in-deck', 'Cellular respiration', { topicId: 'cell' }),
      note('no-deck', 'Mitosis vs meiosis'),
      note('lost-deck', 'Ser vs estar', { topicId: 'gone' }),
      note('never-a-deck', 'CAP theorem', { topicId: 'no-such-deck' }),
    ).then(async () => deleteDocument(await openAppDatabase(), user.id, 'gone')),
  );

  test('dates and sorts a note by its last edit, not by a rating since', async () => {
    const db = await openAppDatabase();
    const wrote = new Date(2026, 1, 3, 9).getTime();
    jest.setSystemTime(wrote);
    await seed(note('rated', 'Rated since'));
    jest.setSystemTime(new Date(2026, 1, 20, 9));
    await seed(note('newer', 'Written since'));
    jest.setSystemTime(new Date(2026, 2, 20, 9));
    saveRating(db, user.id, 'rated', 'Easy', { kind: 'recall' }, schedulingSettings());
    for (const id of ['in-deck', 'no-deck', 'lost-deck', 'never-a-deck']) deleteDocument(db, user.id, id);
    await signedIn();

    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    expect(await screen.findByText('3 Feb')).toBeVisible();
    expect(screen.getAllByRole('link').map((row) => row.props.accessibilityLabel)).toEqual(['Written since', 'Rated since']);
  });

  test('lists every note', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    expect(await screen.findByRole('header', { name: 'All notes' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'All · 4' })).toBeSelected();
    for (const title of ['Cellular respiration', 'Mitosis vs meiosis', 'Ser vs estar', 'CAP theorem']) {
      expect(result(title)).toBeVisible();
    }
  });

  test('groups notes with no deck, a deleted deck or a missing deck as Ungrouped', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Ungrouped · 3' }));

    expect(screen.getByRole('button', { name: 'Ungrouped · 3' })).toBeSelected();
    expect(screen.getByText('Ungrouped notes still come up for revision. Move them into a deck to keep things tidy.')).toBeVisible();
    expect(result('Mitosis vs meiosis')).toBeVisible();
    expect(result('Ser vs estar')).toBeVisible();
    expect(result('CAP theorem')).toBeVisible();
    expect(result('Cellular respiration')).toBeNull();
  });

  test('pressing a note opens it', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('link', { name: 'Ser vs estar' }));

    expect(screen).toHavePathname('/note/lost-deck');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ser vs estar');
    expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  });

  test('shows a note added while it was in the background', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });
    await screen.findByRole('button', { name: 'All · 4' });

    await fireEvent.press(screen.getByRole('button', { name: 'Search notes' }));
    await seed(note('later', 'Big-O of common sorts'));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('link', { name: 'Big-O of common sorts' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'All · 5' })).toBeVisible();
  });
});

describe('All notes filters', () => {
  const morning = new Date(2026, 2, 3, 8);
  const at = (day: number, hour: number) => ({ nextReviewDate: new Date(2026, 2, day, hour).toISOString() });
  const listed = () => screen.queryAllByRole('link').map((row) => row.props.accessibilityLabel);
  const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));

  beforeEach(async () => {
    jest.setSystemTime(morning);
    await signedIn();
    await seed(
      deck('cell', 'Cell Biology'),
      { ...deck('old', 'Old course'), isArchived: true },
      note('overdue', 'Overdue', { topicId: 'cell', reviewData: at(1, 9), flashcard: { front: 'Q', back: '' } }),
      note('tonight', 'Tonight', { reviewData: at(3, 23), tags: ['exam'] }),
      note('tomorrow', 'Tomorrow', { reviewData: at(4, 0), cloze: { text: '{{ATP}}' }, tags: ['exam'] }),
      note('paused', 'Paused', { topicId: 'old', reviewData: at(1, 9), flashcard: { front: '', back: '' } }),
      note('stopped', 'Stopped', { reviewData: {} }),
    );
  });

  test('Due shows the notes Home counts as due', async () => {
    await renderRouter('./src/app', { initialUrl: '/' });
    expect(await screen.findByLabelText(/^Today’s revision, 2 notes due/)).toBeVisible();
    await fireEvent.press(screen.getByRole('tab', { name: 'Decks' }));
    await fireEvent.press(screen.getByRole('link', { name: /All notes/ }));

    await press('Due · 2');

    expect(screen.getByRole('button', { name: 'Due · 2' })).toBeSelected();
    expect(listed().sort()).toEqual(['Overdue', 'Tonight']);
  });

  test('No cards shows the notes with no flashcard or cloze, an emptied one included', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await press('No cards · 3');

    expect(listed().sort()).toEqual(['Paused', 'Stopped', 'Tonight']);
  });

  test('a tag narrows Due', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });
    await press('Tags');
    await press('#exam');

    await press('Due · 2');

    expect(listed()).toEqual(['Tonight']);
  });

  test('Due and No cards say so when they show nothing', async () => {
    const db = await openAppDatabase();
    for (const id of ['overdue', 'tonight', 'paused', 'stopped']) deleteDocument(db, user.id, id);
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await press('Due · 0');
    expect(screen.getByText('No notes are due today.')).toBeVisible();
    await press('No cards · 0');
    expect(screen.getByText('Every note has a card.')).toBeVisible();
  });

  test('Due left open past midnight shows the new day’s notes', async () => {
    jest.setSystemTime(new Date(2026, 2, 3, 23, 59, 30));
    await signedIn();
    await renderRouter('./src/app', { initialUrl: '/all-notes' });
    await press('Due · 2');

    await wait(31_000);

    expect(screen.getByRole('button', { name: 'Due · 3' })).toBeSelected();
    expect(listed()).toContain('Tomorrow');
  });

  test('Due follows the day of the time zone the phone moves to', async () => {
    setTimeZone('Europe/London');
    jest.setSystemTime(new Date('2026-03-03T12:00:00.000Z'));
    await signedIn();
    // 11 pm in London, which is the next day in Tokyo.
    await seed(note('late', 'Late', { reviewData: { nextReviewDate: '2026-03-03T23:00:00.000Z' } }));
    for (const id of ['overdue', 'tonight', 'tomorrow']) deleteDocument(await openAppDatabase(), user.id, id);
    let comeBack: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
      comeBack.push(listener);
      return { remove: () => (comeBack = comeBack.filter((each) => each !== listener)) };
    });
    await renderRouter('./src/app', { initialUrl: '/all-notes' });
    expect(await screen.findByRole('button', { name: 'Due · 1' })).toBeVisible();

    setTimeZone('Asia/Tokyo');
    await act(async () => comeBack.forEach((listener) => listener('active')));

    expect(screen.getByRole('button', { name: 'Due · 0' })).toBeVisible();
  });
});

describe('All notes tags', () => {
  beforeEach(() =>
    seed(
      deck('cell', 'Cell Biology'),
      note('respiration', 'Cellular respiration', { topicId: 'cell', tags: ['exam-1', 'energy'] }),
      note('mitosis', 'Mitosis vs meiosis', { tags: ['exam-1'] }),
      note('cap', 'CAP theorem', { tags: ['databases'] }),
      note('ser', 'Ser vs estar'),
    ),
  );

  async function pickTag(tag: string) {
    await fireEvent.press(await screen.findByRole('button', { name: 'Tags' }));
    await fireEvent.press(screen.getByRole('button', { name: `#${tag}` }));
  }

  test('Tags lists the user’s tags, and picking one shows only the notes with it', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Tags' }));
    for (const tag of ['databases', 'energy', 'exam-1']) {
      expect(screen.getByRole('button', { name: `#${tag}` })).toBeVisible();
    }
    await fireEvent.press(screen.getByRole('button', { name: '#exam-1' }));

    expect(screen.getByRole('button', { name: '#exam-1' })).toBeSelected();
    expect(result('Cellular respiration')).toBeVisible();
    expect(result('Mitosis vs meiosis')).toBeVisible();
    expect(result('CAP theorem')).toBeNull();
    expect(result('Ser vs estar')).toBeNull();
  });

  test('a tag narrows Ungrouped too', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await pickTag('exam-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Ungrouped · 3' }));

    expect(result('Mitosis vs meiosis')).toBeVisible();
    expect(result('Cellular respiration')).toBeNull();
    expect(result('CAP theorem')).toBeNull();
  });

  test('pressing the picked tag again shows every note', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });
    await pickTag('databases');
    expect(result('Ser vs estar')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: '#databases' }));

    expect(screen.queryByRole('button', { name: '#databases' })).toBeNull();
    for (const title of ['Cellular respiration', 'Mitosis vs meiosis', 'CAP theorem', 'Ser vs estar']) {
      expect(result(title)).toBeVisible();
    }
  });

  test('a tag that no listed note has says so', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await pickTag('energy');
    await fireEvent.press(screen.getByRole('button', { name: 'Ungrouped · 3' }));

    expect(screen.getByText('No notes here have #energy.')).toBeVisible();
  });
});

describe('All notes sort', () => {
  const at = (day: number) => new Date(2026, 10, day, 12).getTime();

  beforeEach(async () => {
    jest.useFakeTimers({ now: at(1) });
    await seed(note('mitosis', 'Mitosis vs meiosis'));
    jest.setSystemTime(at(2));
    await seed(note('cap', 'CAP theorem'));
    jest.setSystemTime(at(3));
    await seed(note('ser', 'Ser vs estar'));
    jest.setSystemTime(at(4));
    updateDocument(await openAppDatabase(), user.id, 'mitosis', { content: 'Edited last.' });
    jest.setSystemTime(at(5));
  });

  const order = async () => (await screen.findAllByRole('link')).map((row) => row.props.accessibilityLabel);

  test.each([
    ['Recently edited', ['Mitosis vs meiosis', 'Ser vs estar', 'CAP theorem']],
    ['Least recently edited', ['CAP theorem', 'Ser vs estar', 'Mitosis vs meiosis']],
    ['Newest first', ['Ser vs estar', 'CAP theorem', 'Mitosis vs meiosis']],
    ['Oldest first', ['Mitosis vs meiosis', 'CAP theorem', 'Ser vs estar']],
    ['Title A–Z', ['CAP theorem', 'Mitosis vs meiosis', 'Ser vs estar']],
    ['Title Z–A', ['Ser vs estar', 'Mitosis vs meiosis', 'CAP theorem']],
  ])('sorts by %s', async (label, titles) => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Sort: Recently edited' }));
    await fireEvent.press(screen.getByRole('radio', { name: label }));

    expect(await order()).toEqual(titles);
    expect(screen.getByRole('button', { name: `Sort: ${label}` })).toBeVisible();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  test('the sort menu marks the current sort', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Sort: Recently edited' }));

    expect(screen.getByRole('radio', { name: 'Recently edited' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Title A–Z' })).not.toBeChecked();
  });
});

describe('All notes rows', () => {
  const at = (day: number) => new Date(2026, 10, day, 12).getTime();

  async function seedAt(day: number, doc: NewDocument) {
    jest.setSystemTime(at(day));
    await seed(doc);
  }

  beforeEach(async () => {
    jest.useFakeTimers({ now: at(1) });
    await seedAt(9, note('nov9', 'Photosynthesis overview', { cloze: { text: 'Light reactions in the {{c1::thylakoid}}' } }));
    await seedAt(11, note('nov11', 'Big-O of common sorts', { flashcard: { front: 'Merge sort?', back: 'O(n log n)' } }));
    await seedAt(16, note('mon', 'Ser vs estar'));
    await seedAt(17, note('tue', 'CAP theorem', { flashcard: { front: '', back: '' } }));
    await seedAt(18, note('today', 'Mitosis vs meiosis', {
      content: '**Two identical cells** vs four gametes',
      flashcard: { front: 'Mitosis makes?', back: 'Two cells' },
      cloze: { text: 'Mitosis makes {{c1::two}} cells' },
    }));
    jest.setSystemTime(new Date(2026, 10, 18, 18));
  });

  test('come most recently edited first, with when and which cards', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    const rows = await screen.findAllByRole('link');

    expect(rows.map((row) => row.props.accessibilityLabel)).toEqual([
      'Mitosis vs meiosis',
      'CAP theorem',
      'Ser vs estar',
      'Big-O of common sorts',
      'Photosynthesis overview',
    ]);
    expect(rows[0]).toHaveTextContent('Mitosis vs meiosisTodayTwo identical cells vs four gametesFlashcard · Cloze');
    expect(rows[1]).toHaveTextContent(/^CAP theoremYesterday.*No cards yet$/);
    expect(rows[2]).toHaveTextContent(/^Ser vs estarMon/);
    expect(rows[3]).toHaveTextContent(/^Big-O of common sorts11 Nov.*Flashcard$/);
    expect(rows[4]).toHaveTextContent(/^Photosynthesis overview9 Nov.*Cloze$/);
  });
});

describe('a long list of notes', () => {
  const count = 1200;
  const title = (n: number) => `Note ${String(n).padStart(4, '0')}`;

  // Note 0001 is edited first, so it sorts last, and alone has no deck and a tag.
  beforeEach(async () => {
    const start = new Date(2026, 10, 1).getTime();
    jest.useFakeTimers({ now: start });
    const db = await openAppDatabase();
    createDocument(db, deck('cell', 'Cell Biology'));
    createDocument(db, note('n1', title(1), { tags: ['rare'], content: 'The only one about photosynthesis.' }));
    for (let n = 2; n <= count; n++) {
      jest.setSystemTime(start + n * 60_000);
      createDocument(db, note(`n${n}`, title(n), { topicId: 'cell' }));
    }
  });

  test('All notes draws only its first rows, and scrolling to the end shows the last note', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    expect(await screen.findByRole('button', { name: `All · ${count}` })).toBeVisible();
    expect(result(title(count))).toBeVisible();
    expect(screen.getAllByRole('link').length).toBeLessThan(count);
    expect(result(title(1))).toBeNull();

    await scrollToEnd(screen.getByTestId('all-notes'), count);

    expect(await screen.findByRole('link', { name: title(1) })).toBeVisible();
  });

  test('sorting on All notes reaches a note beyond the rows drawn', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Sort: Recently edited' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Least recently edited' }));

    expect(screen.getAllByRole('link')[0].props.accessibilityLabel).toBe(title(1));
  });

  test('Ungrouped and a tag on All notes reach a note beyond the rows drawn', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Ungrouped · 1' }));
    expect(result(title(1))).toBeVisible();

    await fireEvent.press(screen.getByRole('button', { name: `All · ${count}` }));
    await fireEvent.press(screen.getByRole('button', { name: 'Tags' }));
    await fireEvent.press(screen.getByRole('button', { name: '#rare' }));

    expect(screen.getAllByRole('link').map((row) => row.props.accessibilityLabel)).toEqual([title(1)]);
  });

  test('search finds a note beyond the rows All notes draws', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('photosynthesis');

    expect(await screen.findByText('Notes · 1')).toBeVisible();
    expect(result(title(1))).toBeVisible();
  });

  test('search draws only the first of many results, and scrolling to the end reaches the decks', async () => {
    await seed(deck('notebook', 'Notebook'));
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('note');

    expect(await screen.findByText(`Notes · ${count}`)).toBeVisible();
    expect(screen.getAllByRole('link').length).toBeLessThan(count);
    expect(screen.queryByText('Decks · 1')).toBeNull();

    await scrollToEnd(screen.getByTestId('search-results'), count);

    expect(await screen.findByText('Decks · 1')).toBeVisible();
    expect(result('Notebook')).toBeVisible();
  });
});

test('a signed-out user opening search goes to sign-in', async () => {
  await clearSession();

  await renderRouter('./src/app', { initialUrl: '/search' });

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(screen.queryByLabelText('Search notes')).toBeNull();
});
