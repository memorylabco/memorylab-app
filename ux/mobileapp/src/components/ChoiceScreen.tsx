import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { goBack } from '@/components/goBack';
import { BackIcon, CheckIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

type Props<T> = {
  title: string;
  text: string;
  choices: readonly { value: T; label: string; description?: string }[];
  chosen: T | undefined;
  onChoose: (value: T) => void;
  message?: string;
};

export function ChoiceScreen<T>({ title, text, choices, chosen, onChoose, message }: Props<T>) {
  const colors = useColors();
  const router = useRouter();

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to profile" onPress={() => goBack(router, '/profile')} style={styles.back}>
          <BackIcon color={colors.ink} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          {title}
        </Text>
        <Text style={[styles.text, { color: colors.secondary }]}>{text}</Text>
        {message && (
          <Text accessibilityRole="alert" style={[styles.message, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            {message}
          </Text>
        )}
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
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20 },
  content: { gap: 14, paddingTop: 8, paddingBottom: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  back: { width: 44, height: 44, borderRadius: 22, marginLeft: -8, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  message: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, padding: 12, borderRadius: 12 },
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: fonts.bodySemiBold, fontSize: 15 },
  description: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
});
