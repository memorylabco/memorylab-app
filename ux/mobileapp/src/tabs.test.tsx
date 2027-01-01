import { Dimensions, StyleSheet } from 'react-native';
import { fireEvent, renderRouter, screen, within } from './test/router';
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

afterEach(() => jest.restoreAllMocks());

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

// Android drops a rounded view that has no background, and draws it square once it is given one.
test.each(tabs)('the $label tab alone has a pill behind its icon, and no other tab has one waiting for its colour', async ({ label, path }) => {
  await renderRouter('./src/app', { initialUrl: path === '/' ? '/profile' : '/' });
  await fireEvent.press(screen.getByRole('tab', { name: label }));
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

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
