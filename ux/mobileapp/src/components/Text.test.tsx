import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Text } from './Text';

// iOS's largest accessibility text size.
const largest = 3.571;

function sizeOf(text: string, fontScale: number) {
  const { style, maxFontSizeMultiplier } = screen.getByText(text).props;
  return StyleSheet.flatten(style).fontSize * Math.min(fontScale, maxFontSizeMultiplier || Infinity);
}

test('at the largest text size a title grows less than body text, and is never the smaller of the two', async () => {
  await render(
    <>
      <Text style={{ fontSize: 28 }}>Title</Text>
      <Text style={{ fontSize: 14 }}>Body</Text>
    </>,
  );

  expect(sizeOf('Title', 1.5)).toBe(42);
  expect(sizeOf('Body', 1.5)).toBe(21);
  expect(sizeOf('Title', largest)).toBeLessThanOrEqual(28 * 2);
  expect(sizeOf('Body', largest)).toBeGreaterThanOrEqual(14 * 3);
  expect(sizeOf('Title', largest)).toBeGreaterThanOrEqual(sizeOf('Body', largest));
});
