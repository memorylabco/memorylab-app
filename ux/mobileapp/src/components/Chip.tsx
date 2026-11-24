import { Pressable, StyleSheet, Text } from 'react-native';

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
      <Text style={[styles.chipText, { color: selected ? colors.background : colors.ink }, selected && styles.chipSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    height: 34,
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
