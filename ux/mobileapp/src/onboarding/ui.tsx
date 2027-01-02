import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackIcon, LogoMark } from '@/components/icons';
import { barText, stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { useAndroidBack } from '@/components/useAndroidBack';
import { fonts, useColors } from '@/theme';

type StepProps = {
  step?: number;
  of?: number;
  /** Opens the step before, from "Back" and from Android's own back. */
  onBack?: () => void;
  onSkip?: () => void;
  actions: ReactNode;
  children: ReactNode;
};

/** One screen of onboarding: "Back", its step dots and "Skip setup", those it has, at the top, and its buttons at the bottom. */
export function Step({ step = 0, of, onBack, onSkip, actions, children }: StepProps) {
  const colors = useColors();
  const large = useLargeText();
  useAndroidBack(onBack);
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.column}>
        <View style={styles.top}>
          <View style={styles.back}>
            {onBack && (
              <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={onBack} style={styles.backButton}>
                <BackIcon color={colors.secondary} size={18} />
                <Text {...barText} style={[styles.topLabel, { color: colors.secondary }]}>Back</Text>
              </Pressable>
            )}
          </View>
          {of && (
            <View accessible accessibilityLabel={`Step ${step} of ${of}`} style={styles.dots}>
              {Array.from({ length: of }, (_, index) => (
                <View key={index} style={[styles.dot, { backgroundColor: index < step ? colors.accent : colors.sunken }]} />
              ))}
            </View>
          )}
          <View style={styles.skip}>
            {onSkip && (
              <Pressable accessibilityRole="button" hitSlop={12} onPress={onSkip}>
                <Text {...barText} style={[styles.topLabel, { color: colors.secondary }]}>Skip setup</Text>
              </Pressable>
            )}
          </View>
        </View>
        <ScrollView
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          style={styles.scroll}
        >
          {children}
          {large && <View style={styles.actions}>{actions}</View>}
        </ScrollView>
        {!large && <View style={styles.actions}>{actions}</View>}
      </View>
    </SafeAreaView>
  );
}

export function PrimaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, { backgroundColor: disabled ? colors.sunken : colors.accent }]}
    >
      <Text style={[styles.buttonLabel, { color: disabled ? colors.secondary : colors.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

export function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.button}>
      <Text style={[styles.buttonLabel, { color: colors.ink }]}>{label}</Text>
    </Pressable>
  );
}

export function Hint({ children }: { children: string }) {
  const colors = useColors();
  return <Text style={[styles.hint, { color: colors.secondary }]}>{children}</Text>;
}

export function Heading({ title, text, logo = false }: { title: string; text: string; logo?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.heading}>
      {logo && (
        <View style={styles.logo}>
          <LogoMark size={48} />
        </View>
      )}
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
        {title}
      </Text>
      <Text style={[styles.text, { color: colors.secondary }]}>{text}</Text>
    </View>
  );
}

export type Feature = { icon: keyof typeof icons; title: string; text: string };

const icons = {
  capture: <Path d="M12 5v14M5 12h14" />,
  connect: (
    <>
      <Circle cx="6" cy="6" r="2.5" />
      <Circle cx="18" cy="8" r="2.5" />
      <Circle cx="10" cy="18" r="2.5" />
      <Path d="M8.4 6.4l7.1 1.2M6.8 8.4l2.3 7.2M16.4 10l-4.6 6.1" />
    </>
  ),
  revise: (
    <>
      <Rect x="4" y="7" width="12" height="14" rx="2" />
      <Path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </>
  ),
  note: (
    <>
      <Rect x="5" y="3" width="14" height="18" rx="2" />
      <Path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  cloud: <Path d="M7 19a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.3A3.9 3.9 0 0 1 17.5 19z" />,
  help: <Path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" />,
};

export function Features({ items }: { items: readonly Feature[] }) {
  const colors = useColors();
  const large = useLargeText();
  return (
    <View style={styles.features}>
      {items.map((item) => (
        <View key={item.title} style={[styles.feature, large && stacked]}>
          <View style={[styles.featureIcon, { backgroundColor: colors.accentTint }]}>
            <Svg
              width={22}
              height={22}
              viewBox="0 0 24 24"
              fill="none"
              stroke={colors.onAccentTint}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {icons[item.icon]}
            </Svg>
          </View>
          <View style={[styles.featureText, !large && styles.grow]}>
            <Text style={[styles.featureTitle, { color: colors.ink }]}>{item.title}</Text>
            <Text style={[styles.featureLine, { color: colors.secondary }]}>{item.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 24, paddingBottom: 16 },
  column: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  top: { minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  // As wide as each other, so the dots stay in the middle.
  back: { flex: 1, alignItems: 'flex-start' },
  skip: { flex: 1, alignItems: 'flex-end' },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: -5 },
  topLabel: { fontFamily: fonts.bodySemiBold, fontSize: 15 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 22, height: 6, borderRadius: 3 },
  scroll: { flex: 1 },
  body: { gap: 20, paddingTop: 8, paddingBottom: 16 },
  actions: { gap: 10 },
  button: { minHeight: 54, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: fonts.bodyBold, fontSize: 16, textAlign: 'center' },
  hint: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  heading: { gap: 10 },
  logo: { marginBottom: 6 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  features: { gap: 18 },
  feature: { flexDirection: 'row', gap: 14 },
  featureIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  featureText: { gap: 2 },
  featureTitle: { fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 20 },
  featureLine: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
});
