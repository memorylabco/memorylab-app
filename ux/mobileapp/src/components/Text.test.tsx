import { render, screen } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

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

  // From Android 14, a 26-point title at twice the size grows to about 37, and its 34-point line only to about 41.
  test('is left to the letters on Android 14 and later with larger text, so their tails are drawn', async () => {
    setPhone('android', 36, 1.3);
    await render(
      <Text style={{ fontSize: 26, lineHeight: 34 }}>
        Title <Text style={{ lineHeight: 34 }}>within</Text>
      </Text>,
    );

    expect(lineHeightOf(/^Title/)).toBeUndefined();
    expect(lineHeightOf('within')).toBeUndefined();
  });

  test.each([
    ['at the default size on Android', 'android', 36, 1],
    ['on Android 13, where both grow alike', 'android', 33, 2],
    ['on iOS', 'ios', '27.2', 3.1],
  ] as const)('is the one given %s', async (_, os, version, fontScale) => {
    setPhone(os, version, fontScale);
    await render(<Text style={{ fontSize: 26, lineHeight: 34 }}>Title</Text>);

    expect(lineHeightOf('Title')).toBe(34);
  });
});
