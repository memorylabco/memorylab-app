import { createDocument, deleteDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { Dimensions } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, contentServer, network, user } from './test/fakes';
import { act, fireEvent, renderRouter, screen, within } from './test/router';
import { scrollToEnd } from './test/scroll';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 2, 3, 9), advanceTimers: true });
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...blocks: unknown[]) => ({ type: 'doc', content: blocks });

function page(id: string, title: string, fields: Record<string, unknown> = {}, userId = user.id) {
  return createDocument(db, { id, userId, contentType: 'page', title, content: doc(paragraph(`Text of ${title}`)), ...fields });
}

function note(id: string, title: string, fields: Record<string, unknown> = {}) {
  return createDocument(db, { id, userId: user.id, contentType: 'note', title, content: '', ...fields });
}

function seedPages() {
  page('thesis', 'Thesis reading');
  page('week-3', 'Week 3', { parentId: 'thesis' });
  page('atp', 'ATP synthase', { parentId: 'week-3' });
  page('interview', 'Interview prep');
}

const open = (initialUrl: string) => renderRouter('./src/app', { initialUrl });
const links = () => screen.getAllByRole('link').map((link) => link.props.accessibilityLabel);

test('Decks counts the pages beside All notes, and opens them with each sub-page under its page', async () => {
  seedPages();
  await open('/decks');

  await fireEvent.press(within(screen.getByRole('link', { name: /^Pages/ })).getByText('4 pages'));

  expect(screen).toHavePathname('/pages');
  expect(screen.getByRole('header', { name: 'Pages' })).toBeVisible();
  expect(links()).toEqual(['Interview prep', 'Thesis reading', 'Week 3, in Thesis reading', 'ATP synthase, in Week 3']);
  await fireEvent.press(screen.getByRole('button', { name: 'Back to decks' }));
  expect(screen).toHavePathname('/decks');
});

test('a tablet’s list of decks has Pages too', async () => {
  const get = Dimensions.get;
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation((dim) => (dim === 'window' ? { width: 1194, height: 834, scale: 2, fontScale: 1 } : get(dim)));
  seedPages();
  await open('/decks');

  await fireEvent.press(screen.getByRole('link', { name: /^Pages/ }));

  expect(screen).toHavePathname('/pages');
});

test('Decks shows no Pages without a page of the user’s own that isn’t archived or deleted', async () => {
  page('theirs', 'Someone else’s', {}, 'uid-2');
  page('archived', 'Old', { isArchived: true });
  page('deleted', 'Gone');
  deleteDocument(db, user.id, 'deleted');
  await open('/decks');

  expect(screen.getByRole('link', { name: /All notes/ })).toBeVisible();
  expect(screen.queryByText('Pages')).toBeNull();
});

test('a page whose parent is archived, or in a loop of parents, is still listed', async () => {
  page('old', 'Old', { isArchived: true });
  page('under-old', 'Under old', { parentId: 'old' });
  page('a', 'A', { parentId: 'b' });
  page('b', 'B', { parentId: 'a' });
  await open('/pages');

  expect(links()).toEqual(['A', 'B', 'Under old']);
});

test('many pages can all be reached by scrolling', async () => {
  const count = 300;
  const title = (n: number) => `Page ${String(n).padStart(3, '0')}`;
  db.transaction((tx) => {
    for (let n = 1; n <= count; n++) createDocument(tx, { id: `p-${n}`, userId: user.id, contentType: 'page', title: title(n) });
  });
  await open('/pages');

  await scrollToEnd(screen.getByTestId('pages'), count);

  expect(await screen.findByRole('link', { name: title(count) })).toBeVisible();
});

test('a page opens to its title and text, and says it can be edited in the web app', async () => {
  page('week-3', 'Week 3', {
    content: doc(
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Respiration' }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [paragraph('Glycolysis')] }] },
      { type: 'blockquote', content: [paragraph('Protons cross the membrane.')] },
      { type: 'codeBlock', content: [{ type: 'text', text: 'ADP + Pi' }] },
      { type: 'video', attrs: { src: 'https://example.com/v' } },
      paragraph('The end'),
    ),
  });
  await open('/pages');

  await fireEvent.press(screen.getByRole('link', { name: 'Week 3' }));

  expect(screen).toHavePathname('/page/week-3');
  expect(screen.getByRole('header', { name: 'Week 3' })).toBeVisible();
  expect(screen.getByText('Respiration')).toBeVisible();
  expect(within(screen.getByTestId('list-item')).getByText('1.')).toBeVisible();
  expect(within(screen.getByTestId('list-item')).getByText('Glycolysis')).toBeVisible();
  expect(screen.getByText('Protons cross the membrane.')).toBeVisible();
  expect(screen.getByText('ADP + Pi')).toBeVisible();
  expect(screen.getByText('The end')).toBeVisible();
  expect(screen.getByText('You can edit this page in the web app.')).toBeVisible();
  expect(screen.getByText('Edited today')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(screen).toHavePathname('/pages');
});

test('a page lists its sub-pages and names the page it is in, and each opens', async () => {
  seedPages();
  await open('/page/week-3');

  const subPages = within(screen.getByLabelText('Sub-pages'));
  expect(subPages.getAllByRole('link')).toHaveLength(1);
  await fireEvent.press(subPages.getByRole('link', { name: 'ATP synthase' }));

  expect(screen).toHavePathname('/page/atp');
  expect(screen.getByText('Text of ATP synthase')).toBeVisible();
  expect(screen.queryByLabelText('Sub-pages')).toBeNull();

  await fireEvent.press(screen.getByRole('link', { name: 'In Week 3' }));
  expect(screen).toHavePathname('/page/week-3');
  await fireEvent.press(screen.getByRole('link', { name: 'In Thesis reading' }));
  expect(screen).toHavePathname('/page/thesis');
  expect(screen.queryByRole('link', { name: /^In / })).toBeNull();
});

test('the notes saved from a page are listed under it and open', async () => {
  seedPages();
  createDocument(db, { id: 'cells', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  note('gradient', 'Proton gradient', { referenceId: 'week-3', topicId: 'cells', flashcard: { front: 'Q', back: 'A' } });
  note('elsewhere', 'From another page', { referenceId: 'thesis' });
  note('archived', 'Archived', { referenceId: 'week-3', isArchived: true });
  await open('/page/week-3');

  const notes = within(screen.getByLabelText('Notes from this page'));
  expect(notes.getAllByRole('link')).toHaveLength(1);
  expect(notes.getByText('Cell Biology · Flashcard')).toBeVisible();
  await fireEvent.press(notes.getByRole('link', { name: 'Proton gradient' }));

  expect(screen).toHavePathname('/note/gradient');
});

test('a page without a title or text opens and says it is empty', async () => {
  page('blank', ' ', { content: null });
  await open('/pages');

  await fireEvent.press(screen.getByRole('link', { name: 'Untitled page' }));

  expect(screen.getByRole('header', { name: 'Untitled page' })).toBeVisible();
  expect(screen.getByText('This page is empty.')).toBeVisible();
});

test('pages open and read offline', async () => {
  network.offline = true;
  seedPages();
  await open('/decks');

  await fireEvent.press(screen.getByRole('link', { name: /^Pages/ }));
  await fireEvent.press(screen.getByRole('link', { name: 'Interview prep' }));

  expect(screen.getByText('Text of Interview prep')).toBeVisible();
});

test('a page changed on the web shows the change once it syncs, and one deleted says it isn’t here', async () => {
  acceptIdToken('stored-id-token');
  const server = (network.server = contentServer());
  server.save({ id: 'week-3', contentType: 'page', title: 'Week 3', content: doc(paragraph('First words')) });
  await open('/page/week-3');
  expect(await screen.findByText('First words')).toBeVisible();

  server.save({ id: 'week-3', contentType: 'page', title: 'Week 3', content: doc(paragraph('Better words')) });
  await act(() => jest.advanceTimersByTimeAsync(60_000));
  expect(await screen.findByText('Better words')).toBeVisible();

  server.save({ id: 'week-3', contentType: 'page', title: 'Week 3', _deleted: true });
  await act(() => jest.advanceTimersByTimeAsync(60_000));
  expect(await screen.findByText('This page isn’t on this phone.')).toBeVisible();
});

test('a page archived while it is open says so', async () => {
  seedPages();
  updateDocument(db, user.id, 'interview', { isArchived: true });
  await open('/page/interview');

  expect(screen.getByText(/^Archived/)).toBeVisible();
  expect(screen.getByText('Text of Interview prep')).toBeVisible();
});
