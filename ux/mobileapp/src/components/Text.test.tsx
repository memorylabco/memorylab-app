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

  afterEach(() => jest.restoreAllMocks());

  /** The line's height as a share of its letters' size, as Android draws them: it holds only the letters to their limit. */
  function drawnLine(text: string) {
    const { style, maxFontSizeMultiplier = Infinity } = screen.getByText(text).props;
    const { fontSize, lineHeight } = StyleSheet.flatten(style);
    return androidGrown(lineHeight) / Math.min(androidGrown(fontSize), fontSize * maxFontSizeMultiplier);
  }

  const sizes = [33, 36].flatMap((version) => [1, 1.3, 2].map((fontScale) => [version, fontScale] as const));

  test.each(sizes)('on Android (API %s) at %s times the size, keeps the design’s share of its letters, so their tails are drawn', async (version, fontScale) => {
    setPhone('android', version, fontScale);
    await render(
      <>
        <Text style={{ fontSize: 16, lineHeight: 25 }}>Body</Text>
        <Text style={{ fontSize: 40, lineHeight: 52 }}>Title that stops growing</Text>
        <Text maxFontSizeMultiplier={1.5} style={{ fontSize: 13, lineHeight: 18 }}>
          Bar
        </Text>
      </>,
    );

    expect(drawnLine('Body')).toBeCloseTo(25 / 16);
    expect(drawnLine('Title that stops growing')).toBeCloseTo(52 / 40);
    expect(drawnLine('Bar')).toBeCloseTo(18 / 13);
  });

  // The lowest tails in the app's fonts need a line 1.26 times their size, as Android centres the letters in it.
  test.each(sizes)('on Android (API %s) at %s times the size, has room for tails where the design leaves less', async (version, fontScale) => {
    setPhone('android', version, fontScale);
    await render(
      <>
        <Text style={{ fontSize: 28, lineHeight: 34 }}>Title</Text>
        <Text style={{ fontSize: 52, lineHeight: 60 }}>Never grows</Text>
      </>,
    );

    expect(drawnLine('Title')).toBeCloseTo(1.26);
    expect(drawnLine('Never grows')).toBeCloseTo(1.26);
  });

  // Android rounds a line up to a whole pixel, so a speck more would make it taller.
  test('on Android at the default size is exactly the one given', async () => {
    setPhone('android', 36, 1);
    await render(<Text style={{ fontSize: 26, lineHeight: 34 }}>Title</Text>);

    expect(StyleSheet.flatten(screen.getByText('Title').props.style).lineHeight).toBe(34);
  });

  test.each([1, 3.1])('on iOS is the one given, at %s times the size', async (fontScale) => {
    setPhone('ios', '27.2', fontScale);
    await render(<Text style={{ fontSize: 28, lineHeight: 34 }}>Title</Text>);

    expect(StyleSheet.flatten(screen.getByText('Title').props.style).lineHeight).toBe(34);
  });
});
