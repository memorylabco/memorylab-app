import type { ComponentProps } from 'react';
import { Platform, StyleSheet, Text as NativeText, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';

import { TextSize } from '../../modules/text-size';

const largestSize = 48;

/** How far text in a style may grow, so a long word still fits across a small phone. */
export function largestScale(style: StyleProp<TextStyle>): number | undefined {
  const { fontSize } = StyleSheet.flatten(style) ?? {};
  return fontSize && Math.max(largestSize / fontSize, 1);
}

const defaultSize = 14;

/** How much text in a style is grown on this phone, `most` at most, for what is drawn beside it. */
export function useTextScale(style: StyleProp<TextStyle>, most = largestScale(style) ?? Infinity): number {
  const { fontScale } = useWindowDimensions();
  const { fontSize = defaultSize } = StyleSheet.flatten(style) ?? {};
  const scale = TextSize && fontScale !== 1 ? TextSize.grown(fontSize) / fontSize : fontScale;
  return Math.min(scale, most);
}

// The least line height, as a share of the text's size, in which Android draws the whole of the app's fonts' tails.
const leastLine = 1.26;

/**
 * The line height to ask for, so that a line grows as much as its letters and has room for them. Android cuts off what
 * goes past a line, and from Android 14 it grows a line by less than its letters, as the larger of the two.
 */
function lineHeightToAsk(height: number, fontSize: number, scale: number, most: number) {
  const fits = Platform.OS === 'android' ? Math.max(height, fontSize * leastLine) : height;
  if (!TextSize || scale === 1) return fits;
  const grown = fits * scale;
  return Math.max(TextSize.sizeGrownTo(grown), grown / most);
}

type Props = ComponentProps<typeof NativeText> & {
  /** The height a line needs for more than its letters, such as a formula in it. */
  lineHeight?: number;
};

/** Text that grows with the phone's text size, titles less than the rest, as iOS's own do. */
export function Text({ style, lineHeight, maxFontSizeMultiplier, ...props }: Props) {
  const { fontSize = defaultSize, lineHeight: designed } = StyleSheet.flatten(style) ?? {};
  const most = maxFontSizeMultiplier ?? largestScale(style);
  const scale = useTextScale(style, most);
  const height = lineHeight ?? designed;
  const line = height !== undefined && { lineHeight: lineHeightToAsk(height, fontSize, scale, most ?? Infinity) };
  return <NativeText {...props} maxFontSizeMultiplier={most} style={line ? [style, line] : style} />;
}
