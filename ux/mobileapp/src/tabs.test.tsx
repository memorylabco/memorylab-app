import { Dimensions, StyleSheet } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { initialSyncState, setSyncState } from './sync/syncState';
import { act, fireEvent, renderRouter, screen, within } from './test/router';
import { signedIn } from './test/signedIn';

beforeEach(signedIn);

const tabs = [
  { label: 'Home', path: '/', heading: 'Memory Lab' },
  { label: 'Decks', path: '/decks', heading: 'Decks' },
  { label: 'Revise', path: '/revise', heading: 'Revise' },
  { label: 'Profile', path: '/profile', heading: 'Profile' },
];

function setWindowSize(width: number, height: number) {
  const get = Dimensions.get;
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation((dim) =>
      dim === 'window' ? { width, height, scale: 2, fontScale: 1 } : get(dim),
    );
}

afterEach(() => {
  jest.restoreAllMocks();
  setSyncState(initialSyncState);
});

test.each(tabs)('the $label tab shows its screen', async ({ label, path, heading }) => {
  await renderRouter('./src/app', { initialUrl: path === '/' ? '/profile' : '/' });

  await fireEvent.press(screen.getByRole('tab', { name: label }));

  expect(screen).toHavePathname(path);
  expect(screen.getByRole('header', { name: heading })).toBeVisible();
  expect(screen.getByRole('tab', { name: label })).toBeSelected();
});

test.each(tabs)('the + button on the $label tab opens Study AI', async ({ path }) => {
  await renderRouter('./src/app', { initialUrl: path });

  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));

  expect(screen).toHavePathname('/study-ai');
  expect(screen.getByText('What do you want to ask or remember?')).toBeVisible();
});

test('the bar reads Home, Decks, +, Revise, Profile, and + is never the one selected', async () => {
  await renderRouter('./src/app', { initialUrl: '/' });

  const bar = within(screen.getByRole('tab', { name: 'Home' }).parent!);
  const controls = bar.getAllByLabelText(/./).map((node) => `${node.props.accessibilityLabel}, ${node.props.accessibilityRole}`);
  expect(controls).toEqual(['Home, tab', 'Decks, tab', 'New note, button', 'Revise, tab', 'Profile, tab']);
  expect(bar.getByRole('button', { name: 'New note' })).not.toBeSelected();
});

// Layout isn't worked out in these tests, so this looks for what would take + or its notice out of the flow beside the tab.
test.each(tabs)('nothing in the $label tab is under +, or under the word that it can’t sync', async ({ path, heading }) => {
  await renderRouter('./src/app', { initialUrl: path });
  await act(() => setSyncState({ failing: true }));
  const above = (node: TestInstance | null): TestInstance[] => (node ? [node, ...above(node.parent)] : []);
  const aroundTab = above(screen.getByRole('header', { name: heading }));

  for (const name of ['New note', ...(path === '/profile' ? [] : ['Can’t sync. Your notes are saved on this phone.'])]) {
    const outsideTab = above(screen.getByRole('button', { name })).filter((node) => !aroundTab.includes(node));
    expect(outsideTab.map((node) => StyleSheet.flatten(node.props.style)?.position)).not.toContain('absolute');
  }
});

// Android drops a rounded view that has no background, and draws it square once it is given one.
test.each(tabs)('the $label tab alone has a pill behind its icon, and no other tab has one waiting for its colour', async ({ label, path }) => {
  await renderRouter('./src/app', { initialUrl: path });
  await fireEvent.press(screen.getByRole('tab', { name: label === 'Decks' ? 'Home' : 'Decks' }));
  await fireEvent.press(screen.getByRole('tab', { name: label }));

  const rounded = (tab: string) =>
    within(screen.getByRole('tab', { name: tab }))
      .getByText(tab)
      .parent!.queryAll((node) => StyleSheet.flatten(node.props.style)?.borderRadius !== undefined)
      .map((node) => StyleSheet.flatten(node.props.style));
  for (const tab of tabs) {
    expect(rounded(tab.label)).toEqual(tab.label === label ? [expect.objectContaining({ borderRadius: 15, backgroundColor: '#FEF1DE' })] : []);
  }
});

test('closing Study AI returns to the tab it was opened from', async () => {
  await renderRouter('./src/app', { initialUrl: '/decks' });

  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  expect(screen).toHavePathname('/decks');
});

test('closing capture opened from a link goes to Home', async () => {
  await renderRouter('./src/app', { initialUrl: '/capture' });

  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  expect(screen).toHavePathname('/');
  expect(screen.getByRole('header', { name: 'Memory Lab' })).toBeVisible();
});

test('a tablet shows decks as a list beside a detail pane', async () => {
  setWindowSize(1194, 834);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.getByRole('header', { name: 'Decks' })).toBeVisible();
  expect(screen.getByText('Pick a deck to see its notes.')).toBeVisible();
});

// No tab bar is under them, as one is on a phone.
test('a tablet held upright keeps its decks clear of the bottom of the screen', async () => {
  setWindowSize(834, 1194);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  const around = (node: TestInstance | null): TestInstance[] => (node ? [node, ...around(node.parent)] : []);
  const edges = around(screen.getByRole('header', { name: 'Decks' })).map((node) => node.props.edges).find(Boolean);
  expect(edges).toMatchObject({ bottom: 'additive' });
});

test('a phone shows decks without a detail pane', async () => {
  setWindowSize(390, 844);
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.getByRole('header', { name: 'Decks' })).toBeVisible();
  expect(screen.queryByText('Pick a deck to see its notes.')).toBeNull();
});

test('a tablet keeps every tab and the new note button', async () => {
  setWindowSize(1194, 834);
  await renderRouter('./src/app', { initialUrl: '/' });

  for (const { label } of tabs) {
    expect(screen.getByRole('tab', { name: label })).toBeVisible();
  }
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));

  expect(screen).toHavePathname('/study-ai');
});
