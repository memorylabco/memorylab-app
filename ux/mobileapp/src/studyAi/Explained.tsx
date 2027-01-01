import { LEVELS, type Level } from '@memorylab/agent/explain';
import { Pressable, StyleSheet, View } from 'react-native';

import { PillButton } from '@/capture/parts';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

type Props = {
  /** The level the passage was last explained at. */
  level: Level;
  disabled: boolean;
  onLevel(level: Level): void;
  onQuiz(): void;
};

/** What can be asked of an explained passage: to explain it at another level, or a quiz on it. */
export function Explained({ level, disabled, onLevel, onQuiz }: Props) {
  const colors = useColors();
  return (
    <View style={styles.explained}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Explanation level" style={styles.levels}>
        {LEVELS.map((each) => {
          const checked = each === level;
          return (
            <Pressable
              key={each}
              accessibilityRole="radio"
              accessibilityLabel={each}
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              onPress={() => !checked && onLevel(each)}
              style={[
                styles.level,
                { backgroundColor: checked ? colors.accentTint : colors.card, borderColor: checked ? colors.accent : colors.border },
                disabled && styles.disabled,
              ]}
            >
              <Text style={[styles.label, { color: checked ? colors.onAccentTint : colors.ink }]}>{each}</Text>
            </Pressable>
          );
        })}
      </View>
      <PillButton label="Quiz me on this" variant="outline" disabled={disabled} onPress={onQuiz} style={styles.quiz} />
    </View>
  );
}

const styles = StyleSheet.create({
  explained: {
    gap: 10,
    marginTop: 14,
  },
  levels: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  level: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 999,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  disabled: {
    opacity: 0.45,
  },
  quiz: {
    alignSelf: 'flex-start',
  },
});
