import { createDocument, updateDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { Dimensions, Platform, StyleSheet } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { openAppDatabase } from './storage/appDatabase';
import { contentChanged } from './storage/useContent';
import { initialSyncState, setSyncState } from './sync/syncState';
import { editorPage } from './test/editorPage';
import { acceptIdToken, contentServer, network, user } from './test/fakes';
import { act, fireEvent, renderRouter, screen, within } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  network.server = contentServer();
  await signedIn();
});

afterEach(() => {
  jest.restoreAllMocks();
  setSyncState(initialSyncState);
});

const devices = {
  iPhone: { os: 'ios', width: 440, height: 956 },
  iPad: { os: 'ios', width: 1376, height: 1032 },
  'iPad upright': { os: 'ios', width: 1032, height: 1376 },
  'Android phone': { os: 'android', width: 412, height: 915 },
  'Android tablet': { os: 'android', width: 1280, height: 720 },
  'Android tablet upright': { os: 'android', width: 720, height: 1280 },
} as const;
type Device = keyof typeof devices;

function use(device: Device) {
  const { os, width, height } = devices[device];
  jest.replaceProperty(Platform, 'OS', os);
  jest.spyOn(Platform as { isPad: boolean }, 'isPad', 'get').mockReturnValue(device.startsWith('iPad'));
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width, height, scale: 2, fontScale: 1 });
}

const open = (initialUrl: string) => renderRouter('./src/app', { initialUrl });

// Layout isn't worked out in these tests, so this looks for what centres an element and how wide it may be.
function widestCentred(element: TestInstance | null): number | undefined {
  if (!element) return undefined;
  const { style, contentContainerStyle } = element.props;
  for (const { alignSelf, maxWidth } of [style, contentContainerStyle].map((each) => StyleSheet.flatten(each) ?? {})) {
    if (alignSelf === 'center' && typeof maxWidth === 'number') return maxWidth;
  }
  return widestCentred(element.parent);
}

const longestLine = 680;

test.each(['iPad', 'iPad upright'] as const)('a note on an %s keeps its text, tags, cards, connections and tools in the middle', async (device) => {
  use(device);
  createDocument(db, { id: 'n-osmosis', userId: user.id, contentType: 'note', title: 'Osmosis', content: 'Water crosses.', tags: [] });
  await open('/note/n-osmosis');
  await editorPage();

  for (const part of [
    screen.getByLabelText('Title'),
    screen.getByTestId('note-text'),
    screen.getByRole('button', { name: 'Add tag' }),
    screen.getByRole('button', { name: 'Add flashcard' }),
    screen.getByRole('button', { name: 'Connect a note' }),
    screen.getByTestId('note-tools'),
  ]) {
    expect(widestCentred(part)).toBeLessThanOrEqual(longestLine);
  }
});

test('Study AI on an Android tablet keeps its conversation and its message field in the middle', async () => {
  use('Android tablet');
  await open('/study-ai');

  expect(widestCentred(await screen.findByText('What do you want to ask or remember?'))).toBeLessThanOrEqual(longestLine);
  expect(widestCentred(screen.getByLabelText('Message'))).toBeLessThanOrEqual(longestLine);
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

function seedNotes() {
  const note = { userId: user.id, contentType: 'note', content: 'Water crosses.' } as const;
  createDocument(db, { ...note, id: 'n-osmosis', title: 'Osmosis', tags: ['cells'] });
  createDocument(db, { ...note, id: 'n-diffusion', title: 'Diffusion', tags: [] });
}

describe.each(['iPad', 'iPad upright', 'Android tablet', 'Android tablet upright'] as const)('on an %s, in the middle', (device) => {
  beforeEach(() => {
    use(device);
    seedNotes();
  });

  test('Search keeps its field, filters and results', async () => {
    await open('/search');
    await fireEvent.changeText(screen.getByLabelText('Search notes'), 'osmosis');

    for (const part of [
      screen.getByLabelText('Search notes'),
      screen.getByRole('button', { name: 'Cancel' }),
      screen.getByRole('button', { name: 'Cards' }),
      await screen.findByRole('link', { name: 'Osmosis' }),
      screen.getByRole('button', { name: 'Ask Study AI about “osmosis”' }),
    ]) {
      expect(widestCentred(part)).toBeLessThanOrEqual(longestLine);
    }
  });

  test('All notes keeps its sort, filters, notes and what is done to those selected', async () => {
    await open('/all-notes');
    for (const part of [
      screen.getByRole('button', { name: 'Sort: Recently edited' }),
      screen.getByRole('button', { name: 'All · 2' }),
      screen.getByRole('link', { name: 'Osmosis' }),
    ]) {
      expect(widestCentred(part)).toBeLessThanOrEqual(longestLine);
    }

    await press('Select');
    expect(widestCentred(screen.getByRole('button', { name: 'Archive' }))).toBeLessThanOrEqual(longestLine);
  });

  test('Pages keeps its list', async () => {
    createDocument(db, { id: 'p-cells', userId: user.id, contentType: 'page', title: 'Cells' });
    await open('/pages');

    expect(widestCentred(screen.getByRole('link', { name: 'Cells' }))).toBeLessThanOrEqual(longestLine);
  });

  test('Tags keeps its field, tags and what went wrong', async () => {
    await open('/tags');
    expect(widestCentred(screen.getByLabelText('Find a tag'))).toBeLessThanOrEqual(longestLine);
    expect(widestCentred(screen.getByText('#cells'))).toBeLessThanOrEqual(longestLine);

    await press('Rename tag cells');
    updateDocument(db, user.id, 'n-osmosis', { tags: [] });
    await act(async () => contentChanged());
    expect(widestCentred(screen.getByRole('alert'))).toBeLessThanOrEqual(longestLine);
  });
});

describe.each(['Android tablet', 'Android tablet upright'] as const)('on an %s, in the middle', (device) => {
  beforeEach(() => {
    use(device);
    seedNotes();
  });

  test('New deck keeps its fields, and its topics', async () => {
    await open('/new-deck');
    for (const part of [screen.getByLabelText('Name'), screen.getByLabelText('Description (optional)')]) {
      expect(widestCentred(part)).toBeLessThanOrEqual(longestLine);
    }

    await press('Topic: No topic');
    for (const part of [
      screen.getByLabelText('Search topics'),
      screen.getByRole('radio', { name: 'No topic' }),
      screen.getByRole('button', { name: 'Use no topic' }),
    ]) {
      expect(widestCentred(part)).toBeLessThanOrEqual(longestLine);
    }
  });

  test('Connect a note keeps its field and its notes', async () => {
    await open('/connect/n-osmosis');
    await fireEvent.changeText(screen.getByLabelText('Search your notes'), 'diffusion');

    expect(widestCentred(screen.getByLabelText('Search your notes'))).toBeLessThanOrEqual(longestLine);
    expect(widestCentred(await screen.findByRole('button', { name: 'Connect Diffusion' }))).toBeLessThanOrEqual(longestLine);
  });
});

test('Profile on an iPad is in the middle, as wide as Home', async () => {
  use('iPad');
  await open('/');
  const home = widestCentred(screen.getByText('Your decks'));
  await screen.unmount();
  await open('/profile');

  expect(widestCentred(screen.getByText('Daily reminder'))).toBe(home);
});

test.each(['iPhone', 'iPad', 'iPad upright'] as const)('Home on an %s says Memory Lab once, and can be searched', async (device) => {
  use(device);
  await open('/');

  expect(screen.getAllByText('Memory Lab')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Search notes and decks' })).toBeVisible();
});

describe.each([
  ['iPhone', 'phone'],
  ['iPad', 'iPad'],
  ['Android phone', 'phone'],
  ['Android tablet', 'tablet'],
  ['Android tablet upright', 'tablet'],
] as const)('on an %s', (device, name) => {
  beforeEach(() => use(device));

  test(`Profile says what is on this ${name}`, async () => {
    await open('/profile');
    await act(() => setSyncState({ failing: false, caughtUp: true }));

    expect(within(screen.getByLabelText('Sync')).getByText(`Everything on this ${name} is synced.`)).toBeVisible();
  });

  test(`what can’t sync is said to be saved on this ${name}`, async () => {
    await open('/');
    await act(() => setSyncState({ failing: true }));

    expect(screen.getByRole('button', { name: `Can’t sync. Your notes are saved on this ${name}.` })).toBeVisible();
  });

  test.each([
    ['/note/n-none', `This note isn’t on this ${name}.`],
    ['/page/p-none', `This page isn’t on this ${name}.`],
    ['/deck/d-none', `This deck isn’t on this ${name}.`],
    ['/theme', `System follows this ${name}’s light or dark setting. The choice is kept on this ${name} only.`],
    ['/dictation-language', `Dictation listens on this ${name} only, in a language it can recognise offline.`],
  ])('%s calls it that too', async (url, said) => {
    await open(url);

    expect(await screen.findByText(said)).toBeVisible();
  });
});
