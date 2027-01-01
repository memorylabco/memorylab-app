import { render, screen } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

import { androidGrown } from '../test/fakes';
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

describe('the height of a line', () => {
  function setPhone(os: 'ios' | 'android', version: number | string, fontScale: number) {
    const get = Dimensions.get;
    jest.replaceProperty(Platform, 'OS', os);
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
    jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (dim === 'window' ? { ...get(dim), fontScale } : get(dim)));
  }

  const lineHeightOf = (text: string | RegExp) => StyleSheet.flatten(screen.getByText(text).props.style).lineHeight;

  afterEach(() => jest.restoreAllMocks());

  test.each([1.3, 2])('grows as much as the letters on Android 14 and later at %s times the size, so their tails are drawn', async (fontScale) => {
    setPhone('android', 36, fontScale);
    await render(<Text style={{ fontSize: 26, lineHeight: 34 }}>Title</Text>);

    expect(androidGrown(34) / androidGrown(26)).toBeLessThan(34 / 26);
    expect(androidGrown(lineHeightOf('Title')!) / androidGrown(26)).toBeCloseTo(34 / 26);
  });

  // The lowest tails in the app's fonts need a line 1.26 times their size, as Android centres the letters in it.
  test.each([1, 1.3, 2])('has room for the letters’ tails on Android where the design leaves less, at %s times the size', async (fontScale) => {
    setPhone('android', 36, fontScale);
    await render(<Text style={{ fontSize: 28, lineHeight: 34 }}>Title</Text>);

    expect(androidGrown(lineHeightOf('Title')!) / androidGrown(28)).toBeCloseTo(1.26);
  });

  test('still fits its letters where they stop growing', async () => {
    setPhone('android', 36, 2);
    await render(<Text style={{ fontSize: 40, lineHeight: 52 }}>Title</Text>);
    const { maxFontSizeMultiplier } = screen.getByText('Title').props;

    const lineHeight = lineHeightOf('Title')!;
    expect(Math.min(androidGrown(lineHeight), lineHeight * maxFontSizeMultiplier)).toBeCloseTo((52 / 40) * 48);
  });

  test('grows no more than text given a limit of its own, as a bar’s is', async () => {
    setPhone('android', 36, 2);
    await render(<Text maxFontSizeMultiplier={1.5} style={{ fontSize: 12, lineHeight: 16 }}>Title</Text>);

    const lineHeight = lineHeightOf('Title')!;
    expect(Math.min(androidGrown(lineHeight), lineHeight * 1.5)).toBeCloseTo(16 * 1.5);
  });

  test.each([
    ['at the default size on Android', 'android', 36, 1],
    ['on Android 13, where both grow alike', 'android', 33, 2],
    ['on iOS', 'ios', '27.2', 3.1],
    ['on iOS, even for a line shorter than its letters', 'ios', '27.2', 1, 28],
  ] as const)('is the one given %s', async (_, os, version, fontScale, fontSize: number = 26) => {
    setPhone(os, version, fontScale);
    await render(<Text style={{ fontSize, lineHeight: 34 }}>Title</Text>);

    expect(lineHeightOf('Title')).toBeCloseTo(34);
  });
});
