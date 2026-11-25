import { StyleSheet, type ViewStyle } from 'react-native';

import type { Colors } from '@/theme';

export type Place = { first: boolean; last: boolean };

export const placeOf = (index: number, count: number): Place => ({ first: index === 0, last: index === count - 1 });

// A virtualized list can't wrap its rows in one view, so each row draws its own part of the card.
export function cardRow(
  { first, last }: Place,
  colors: Colors,
  { width = StyleSheet.hairlineWidth, separator = colors.border }: { width?: number; separator?: string } = {},
): ViewStyle {
  const radius = 20;
  return {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderLeftWidth: width,
    borderRightWidth: width,
    borderTopWidth: width,
    borderTopColor: first ? colors.border : separator,
    borderBottomWidth: last ? width : 0,
    borderTopLeftRadius: first ? radius : 0,
    borderTopRightRadius: first ? radius : 0,
    borderBottomLeftRadius: last ? radius : 0,
    borderBottomRightRadius: last ? radius : 0,
  };
}
