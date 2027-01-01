import type { ComponentProps } from 'react';
import { StyleSheet, Text as NativeText, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';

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

/**
 * The line height to ask for, so that a line grows as much as its letters. Android 14 and later grow it by less, as the
 * larger of the two, which would cut off the letters' tails.
 */
function lineHeightToAsk(height: number, scale: number, most: number) {
  if (!TextSize || scale === 1) return height;
  const grown = height * scale;
  return Math.max(TextSize.sizeGrownTo(grown), grown / most);
}

type Props = ComponentProps<typeof NativeText> & {
  /** The height a line needs for more than its letters, such as a formula in it. */
  lineHeight?: number;
};

/** Text that grows with the phone's text size, titles less than the rest, as iOS's own do. */
export function Text({ style, lineHeight = StyleSheet.flatten(style)?.lineHeight, maxFontSizeMultiplier, ...props }: Props) {
  const most = maxFontSizeMultiplier ?? largestScale(style);
  const scale = useTextScale(style, most);
  const line = lineHeight !== undefined && { lineHeight: lineHeightToAsk(lineHeight, scale, most ?? Infinity) };
  return <NativeText {...props} maxFontSizeMultiplier={most} style={line ? [style, line] : style} />;
}
