import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { readingColumn } from '@/components/column';
import { barText } from '@/components/largeText';
import { Notices } from '@/components/Notices';
import { Text } from '@/components/Text';
import { fonts, light, useColors, type Colors } from '@/theme';
import { languageCode, languageName } from './dictationLanguage';
import type { Dictation } from './useDictation';

// The accent is the same in both themes, so the ink on it is too.
export const onAccent = light.ink;

export function MicIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="9" y="3" width="6" height="11" rx="3" />
      <Path d="M5 11a7 7 0 0 0 14 0" />
      <Path d="M12 18v3" />
    </Svg>
  );
}

/** The lines of the link icon, drawn in a 24 by 24 box. */
export function LinkPaths() {
  return (
    <>
      <Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <Path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  );
}

export function PillButton({
  label,
  onPress,
  disabled,
  variant = 'accent',
  accessibilityLabel,
  maxFontSizeMultiplier,
  style,
  children,
}: {
  label?: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'accent' | 'outline' | 'suggestion' | 'plain';
  accessibilityLabel?: string;
  maxFontSizeMultiplier?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const colors = useColors();
  const look = looks(colors)[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.pill, look.box, disabled && styles.disabled, style]}
    >
      {children}
      {label !== undefined && (
        <Text {...(maxFontSizeMultiplier && { maxFontSizeMultiplier })} style={[styles.pillText, { color: look.text }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const looks = (colors: Colors) => ({
  accent: { box: { backgroundColor: colors.accent }, text: onAccent },
  outline: { box: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }, text: colors.ink },
  suggestion: {
    box: { borderWidth: 1.5, borderStyle: 'dashed' as const, borderColor: colors.link, backgroundColor: colors.accentTint },
    text: colors.link,
  },
  plain: { box: {}, text: colors.ink },
});

export function DictationBar({ dictation }: { dictation: Dictation }) {
  const colors = useColors();
  return (
    <View style={styles.dictation}>
      {dictation.problem && (
        <Notices>
          <Text {...barText} accessibilityRole="alert" style={[styles.problem, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            {dictation.problem}
          </Text>
        </Notices>
      )}
      {dictation.listening && (
        <View style={[styles.listening, { backgroundColor: colors.plus }]}>
          <View style={[styles.mic, { backgroundColor: colors.accent }]}>
            <MicIcon color={onAccent} />
          </View>
          <View style={styles.listeningText}>
            <Text {...barText} style={[styles.listeningTitle, { color: colors.onPlus }]}>Listening… on-device</Text>
            {dictation.heard !== '' && (
              <Text {...barText} numberOfLines={1} style={[styles.heard, { color: colors.onPlus }]}>
                “{dictation.heard}”
              </Text>
            )}
          </View>
          <PillButton {...barText} label="Stop" variant="outline" onPress={dictation.stop} />
        </View>
      )}
    </View>
  );
}

/** `short` leaves out the word, for the formatting tools beside it. */
export function DictateButton({ dictation, short = false }: { dictation: Dictation; short?: boolean }) {
  const colors = useColors();
  if (dictation.listening) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Dictate"
      accessibilityHint={dictation.language && `Listens in ${languageName(dictation.language)}`}
      onPress={() => void dictation.start()}
      style={[styles.dictate, { backgroundColor: colors.plus }]}
    >
      <MicIcon color={colors.onPlus} />
      {!short && <Text {...barText} style={[styles.pillText, { color: colors.onPlus }]}>Dictate</Text>}
      {dictation.language && (
        <Text {...barText} style={[styles.language, { color: colors.onPlus }]}>
          {languageCode(dictation.language)}
        </Text>
      )}
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  pill: {
    minHeight: 40,
    paddingVertical: 4,
    paddingHorizontal: 16,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    flexShrink: 1,
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.4,
  },
  dictation: {
    ...readingColumn,
    flexShrink: 1,
  },
  problem: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 12,
  },
  listening: {
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 22,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  mic: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listeningText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  listeningTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  heard: {
    fontFamily: fonts.body,
    fontSize: 13,
    opacity: 0.8,
  },
  dictate: {
    minHeight: 44,
    paddingVertical: 4,
    paddingHorizontal: 14,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  language: {
    fontFamily: fonts.body,
    fontSize: 12,
    opacity: 0.7,
  },
});
