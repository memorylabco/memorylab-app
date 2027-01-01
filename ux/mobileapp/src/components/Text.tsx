import type { ComponentProps } from 'react';
import { Platform, StyleSheet, Text as NativeText, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';

const largestSize = 48;

/** How far text in a style may grow, so a long word still fits across a small phone. */
export function largestScale(style: StyleProp<TextStyle>): number | undefined {
  const { fontSize } = StyleSheet.flatten(style) ?? {};
  return fontSize && Math.max(largestSize / fontSize, 1);
}

/** How much text in a style is grown on this phone, for what is drawn beside it. */
export function useTextScale(style: StyleProp<TextStyle>): number {
  return Math.min(useWindowDimensions().fontScale, largestScale(style) ?? Infinity);
}

/**
 * Whether larger sizes grow by less than small ones, as on Android 14 and later once text is larger than the default. A
 * line height then grows by less than its letters do, and would cut off their tails.
 */
function useGrowsUnevenly() {
  const { fontScale } = useWindowDimensions();
  return Platform.OS === 'android' && Platform.Version >= 34 && fontScale > 1;
}

type Props = ComponentProps<typeof NativeText> & {
  /** The height a line needs for more than its letters, such as a formula in it. */
  lineHeight?: number;
};

/** Text that grows with the phone's text size, titles less than the rest, as iOS's own do. */
export function Text({ lineHeight, style, ...props }: Props) {
  const unevenly = useGrowsUnevenly();
  const scale = useTextScale(style);
  // Android never shrinks the height given, so one already grown is enough.
  const line = unevenly ? { lineHeight: lineHeight && lineHeight * scale } : lineHeight !== undefined && { lineHeight };
  return <NativeText maxFontSizeMultiplier={largestScale(style)} {...props} style={line ? [style, line] : style} />;
}
