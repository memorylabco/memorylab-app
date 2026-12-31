import { StyleSheet, View } from 'react-native';

import { PencilIcon } from '@/components/icons';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

/** Says where pages are written, as the phone only shows them. */
export function ReadOnly({ children }: { children: string }) {
  const colors = useColors();
  const large = useLargeText();
  return (
    <View style={[styles.box, large && stacked, { backgroundColor: colors.chip }]}>
      <PencilIcon color={colors.onChip} size={16} />
      <Text style={[styles.text, !large && styles.grow, { color: colors.onChip }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  grow: {
    flex: 1,
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});
