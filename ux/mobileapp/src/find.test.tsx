import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { clearSession, saveSession } from './auth/session';
import { createDocument, deleteDocument, type NewDocument } from './storage/content';
import { openAppDatabase } from './storage/database';
import { content } from './storage/schema';
import { user } from './test/fakes';
import { signedIn } from './test/signedIn';

const otherUser = 'uid-2';

beforeEach(async () => {
  await signedIn();
  const db = await openAppDatabase();
  db.delete(content).run();
});

afterEach(() => jest.useRealTimers());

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

async function search(text: string) {
  await fireEvent.changeText(searchBox(), text);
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

    expect(await screen.findByText('Search your notes by title or content.')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });

  test('a query that matches nothing says so', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('photosynthesis');

    expect(await screen.findByText('No notes match “photosynthesis”.')).toBeVisible();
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

  test('pressing a result opens the note', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('cap');
    await fireEvent.press(await screen.findByRole('link', { name: 'CAP theorem' }));

    expect(screen).toHavePathname('/note/cap');
    expect(screen.getByRole('header', { name: 'CAP theorem' })).toBeVisible();
    expect(screen.getByText('Pick two of consistency, availability, partition tolerance.')).toBeVisible();
  });

  test('Cancel goes back to where search was opened from', async () => {
    await renderRouter('./src/app', { initialUrl: '/all-notes' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Search notes' }));
    expect(screen).toHavePathname('/search');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen).toHavePathname('/all-notes');
  });
});

describe('what search and All notes leave out', () => {
  beforeEach(() =>
    seed(
      note('mine', 'Mitochondria'),
      { ...note('theirs', 'Mitochondria of another account'), userId: otherUser },
      note('archived', 'Mitochondria, archived', { isArchived: true }),
      note('deleted', 'Mitochondria, deleted'),
    ).then(async () => deleteDocument(await openAppDatabase(), user.id, 'deleted')),
  );

  test('search shows only the signed-in user’s live notes', async () => {
    await renderRouter('./src/app', { initialUrl: '/search' });

    await search('mito');

    expect(await screen.findByText('Notes · 1')).toBeVisible();
    expect(result('Mitochondria')).toBeVisible();
    expect(result('Mitochondria of another account')).toBeNull();
    expect(result('Mitochondria, archived')).toBeNull();
    expect(result('Mitochondria, deleted')).toBeNull();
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
    expect(screen.getByRole('header', { name: 'Ser vs estar' })).toBeVisible();
    expect(screen.getByText('Ungrouped')).toBeVisible();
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

test('a signed-out user opening search goes to sign-in', async () => {
  await clearSession();

  await renderRouter('./src/app', { initialUrl: '/search' });

  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(screen.queryByLabelText('Search notes')).toBeNull();
});
