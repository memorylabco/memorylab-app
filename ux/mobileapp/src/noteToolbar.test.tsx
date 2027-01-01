import { act, fireEvent, renderRouter, screen } from './test/router';

import { type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { StyleSheet } from 'react-native';
import { openAppDatabase } from './storage/appDatabase';
import { editorPage } from './test/editorPage';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

/** Each button in the row by how much of its 44 points shows, from 0 to 1, in a row that many points wide. */
async function shownIn(width: number) {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  await editorPage();
  const row = screen.getByTestId('note-tools');
  await act(async () => void fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 44 } } }));
  const { gap } = StyleSheet.flatten(screen.getByTestId('note-tools').props.contentContainerStyle);
  const names = ['Ask AI', 'Explain', 'Link a note', 'Bulleted list', 'Numbered list', 'Bold', 'Italic', 'Heading', 'Code'];
  const places = screen
    .getAllByRole('button')
    .map((button) => button.props.accessibilityLabel as string)
    .filter((name) => names.includes(name));
  expect([...places].sort()).toEqual([...names].sort());
  return new Map(places.map((name, at) => [name, Math.min(1, Math.max(0, (width - at * (44 + gap)) / 44))]));
}

// What Dictate and Hide keyboard leave the row on an iPhone 17, with the keyboard up and away.
test.each([252, 244])('in a row %i points wide both list buttons show whole, and the last in sight is cut in half', async (width) => {
  const shown = await shownIn(width);

  expect(shown.get('Bulleted list')).toBe(1);
  expect(shown.get('Numbered list')).toBe(1);
  expect([...shown.values()].filter((part) => part > 0 && part < 1)).toEqual([expect.closeTo(0.5)]);
});

test('on a narrower phone the numbered list is the button cut in half', async () => {
  const shown = await shownIn(225);

  expect(shown.get('Bulleted list')).toBe(1);
  expect(shown.get('Numbered list')).toBeCloseTo(0.5);
});

test('a row too narrow for only the last button cuts one in half too', async () => {
  const shown = await shownIn(400);

  expect([...shown.values()].filter((part) => part > 0 && part < 1)).toEqual([expect.closeTo(0.5)]);
});

test('a row wide enough shows every button whole, at their usual spacing', async () => {
  expect([...(await shownIn(500)).values()]).toEqual(Array(9).fill(1));

  expect(screen.getByTestId('note-tools').props.contentContainerStyle).toMatchObject({ gap: 4 });
});
