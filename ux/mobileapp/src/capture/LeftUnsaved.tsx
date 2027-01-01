import { StyleSheet } from 'react-native';

import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

/** Says that changes left on the phone aren't saved, and if they are to text the note has since had `changedElsewhere`. */
export function LeftUnsaved({ changedElsewhere, to = 'note' }: { changedElsewhere: boolean; to?: 'note' | 'card' }) {
  const colors = useColors();
  return (
    <Text accessibilityRole="alert" style={[styles.notice, { color: colors.ink, backgroundColor: colors.accentTint }]}>
      {!changedElsewhere
        ? 'These changes aren’t saved yet.'
        : `This note was changed somewhere else while you were editing it. Your changes aren’t saved yet. ${
            to === 'card'
              ? 'Keep your version with the button below, or discard it to use the other.'
              : 'Save to keep your version, or close and discard it to use the other.'
          }`}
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
