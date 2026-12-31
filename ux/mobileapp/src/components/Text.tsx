import type { ComponentProps } from 'react';
import { StyleSheet, Text as NativeText, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';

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

/** Text that grows with the phone's text size, titles less than the rest, as iOS's own do. */
export function Text(props: ComponentProps<typeof NativeText>) {
  return <NativeText maxFontSizeMultiplier={largestScale(props.style)} {...props} />;
}
