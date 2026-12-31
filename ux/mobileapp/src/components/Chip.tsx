import { Pressable, StyleSheet } from 'react-native';

import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        selected ? { backgroundColor: colors.ink } : { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
      ]}
    >
      <Text {...barText} style={[styles.chipText, { color: selected ? colors.background : colors.ink }, selected && styles.chipSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  chipSelected: {
    fontFamily: fonts.bodyBold,
  },
});
