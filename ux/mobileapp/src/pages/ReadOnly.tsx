import { StyleSheet, Text, View } from 'react-native';

import { PencilIcon } from '@/components/icons';
import { fonts, useColors } from '@/theme';

/** Says where pages are written, as the phone only shows them. */
export function ReadOnly({ children }: { children: string }) {
  const colors = useColors();
  return (
    <View style={[styles.box, { backgroundColor: colors.chip }]}>
      <PencilIcon color={colors.onChip} size={16} />
      <Text style={[styles.text, { color: colors.onChip }]}>{children}</Text>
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
  text: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});
