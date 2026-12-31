import type { AiMode } from '@memorylab/core';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { CheckIcon } from '@/components/icons';
import { useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { aiModeChoices } from '@/settings/aiModes';
import { fonts, useColors } from '@/theme';

/** Autopilot and Copilot as radio buttons, each with an example of a note it filed or suggests filing. */
export function ModeChoices({ label, chosen, onChoose }: { label: string; chosen: AiMode; onChoose: (mode: AiMode) => void }) {
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.modes}>
      {aiModeChoices.map(({ value, label: name, description }) => {
        const checked = value === chosen;
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityHint={description}
            accessibilityState={{ checked }}
            onPress={() => onChoose(value)}
            style={[
              styles.mode,
              checked ? { borderColor: colors.accent, backgroundColor: colors.picked } : { borderColor: colors.border, backgroundColor: colors.card },
            ]}
          >
            <View style={[styles.radio, { borderColor: checked ? colors.ink : colors.radio, borderWidth: checked ? 6 : 2 }]} />
            <View style={styles.modeText}>
              <Text style={[styles.modeName, { color: colors.ink }]}>{name}</Text>
              <Text style={[styles.modeLine, { color: colors.body }]}>{description}</Text>
              <Example mode={value} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Example({ mode }: { mode: AiMode }) {
  const colors = useColors();
  const large = useLargeText();
  const chip =
    mode === 'autopilot'
      ? { borderColor: colors.chip, backgroundColor: colors.chip }
      : { borderColor: colors.radio, borderStyle: 'dashed' as const, backgroundColor: 'transparent' };
  return (
    <View style={[styles.example, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <View style={styles.exampleRow}>
        <Text style={[styles.exampleNote, large && styles.wholeRow, { color: colors.ink }]}>Present subjunctive</Text>
        {mode === 'autopilot' ? (
          <View style={styles.filed}>
            <CheckIcon color={colors.success} size={12} />
            <Text style={[styles.exampleSmall, styles.bold, { color: colors.success }]}>Filed</Text>
          </View>
        ) : (
          <>
            <Pill label="Add" color={colors.onPlus} style={{ borderColor: colors.plus, backgroundColor: colors.plus }} button />
            <Pill label="Change" color={colors.ink} style={{ borderColor: colors.border }} button />
          </>
        )}
      </View>
      <View style={styles.exampleRow}>
        {['Spanish verbs', '#grammar'].map((name) => (
          <Pill key={name} label={name} color={colors.onChip} style={chip} />
        ))}
      </View>
    </View>
  );
}

function Pill({ label, color, style, button = false }: { label: string; color: string; style: ViewStyle; button?: boolean }) {
  return (
    <View style={[button ? styles.exampleButton : styles.exampleChip, style]}>
      <Text style={[styles.exampleSmall, button ? styles.bold : styles.semiBold, { color }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  modes: { gap: 10 },
  mode: { flexDirection: 'row', gap: 12, padding: 14, borderWidth: 1, borderRadius: 18 },
  radio: { width: 20, height: 20, marginTop: 1, borderRadius: 10 },
  modeText: { flex: 1, gap: 6 },
  modeName: { fontFamily: fonts.bodyBold, fontSize: 16, lineHeight: 20 },
  modeLine: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  example: { marginTop: 4, gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderRadius: 12 },
  exampleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  wholeRow: { flexBasis: '100%' },
  exampleNote: { flex: 1, fontFamily: fonts.bodyBold, fontSize: 13, lineHeight: 16 },
  exampleSmall: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16 },
  bold: { fontFamily: fonts.bodyBold },
  filed: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  semiBold: { fontFamily: fonts.bodySemiBold },
  exampleButton: { paddingVertical: 1, paddingHorizontal: 10, borderWidth: 1, borderRadius: 999 },
  exampleChip: { paddingVertical: 2, paddingHorizontal: 8, borderWidth: 1, borderRadius: 999 },
});
