import { Pressable, StyleSheet, View } from 'react-native';

import { fonts, useColors } from '@/theme';
import { CheckIcon } from './icons';
import { Text } from './Text';

export type Choice<T> = { value: T; label: string; description?: string };

type Props<T> = {
  /** What the choice is of, for a screen reader. */
  label: string;
  choices: readonly Choice<T>[];
  chosen: T | undefined;
  onChoose(value: T): void;
};

/** A list to pick one from. */
export function Choices<T>({ label: title, choices, chosen, onChoose }: Props<T>) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={title}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      {choices.map(({ value, label, description }, index) => {
        const checked = value === chosen;
        return (
          <Pressable
            key={label}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityHint={description}
            accessibilityState={{ checked }}
            onPress={() => onChoose(value)}
            style={[
              styles.row,
              { backgroundColor: checked ? colors.picked : colors.card },
              index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
            ]}
          >
            <View style={styles.rowText}>
              <Text style={[styles.rowLabel, { color: colors.ink }]}>{label}</Text>
              {description && <Text style={[styles.description, { color: colors.secondary }]}>{description}</Text>}
            </View>
            {checked && <CheckIcon color={colors.ink} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: fonts.bodySemiBold, fontSize: 15 },
  description: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
});
