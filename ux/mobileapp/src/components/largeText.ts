import { useWindowDimensions } from 'react-native';

/** Whether the phone's text size is one of iOS's accessibility sizes, at which a row's parts go under each other. */
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= 1.5;
}

/** Puts a row's parts under each other. */
export const stacked = { flexDirection: 'column', alignItems: 'flex-start' } as const;

/** For the text of bars, and of controls that must share the screen with the keyboard. iOS's own bars grow less still. */
export const barText = { maxFontSizeMultiplier: 1.5 };
