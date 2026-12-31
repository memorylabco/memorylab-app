import { StyleSheet, Text } from 'react-native';

import { fonts, useColors } from '@/theme';

/** Says that changes left on the phone are to text the note has since had changed on another device. */
export function ChangedElsewhere() {
  const colors = useColors();
  return (
    <Text accessibilityRole="alert" style={[styles.notice, { color: colors.ink, backgroundColor: colors.accentTint }]}>
      This note was changed somewhere else while you were editing it. Your changes aren’t saved yet. Save to keep your
      version, or close and discard it to use the other.
    </Text>
  );
}

const styles = StyleSheet.create({
  notice: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
});
