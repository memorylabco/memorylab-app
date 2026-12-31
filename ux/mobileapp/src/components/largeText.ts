import { useWindowDimensions } from 'react-native';

// The narrowest and widest iPhones.
const narrow = 375;
const wide = 440;

/** Whether the phone's text is large for the width of its screen, so a row's parts go under each other. */
export function useLargeText(): boolean {
  const { fontScale, width } = useWindowDimensions();
  return (fontScale * narrow) / Math.min(width, wide) >= 1.1;
}

/** Puts a row's parts under each other. */
export const stacked = { flexDirection: 'column', alignItems: 'flex-start' } as const;

/** For the text of bars, and of controls that must share the screen with the keyboard. iOS's own bars grow less still. */
export const barText = { maxFontSizeMultiplier: 1.5 };
