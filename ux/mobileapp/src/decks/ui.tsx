import { deckSwatches } from '@memorylab/core';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

export function Swatch({ color, size, radius }: { color: string | undefined; size: number; radius: number }) {
  const colors = useColors();
  return <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: color ?? colors.border }} />;
}

export function ColourPicker({
  value,
  onChange,
  size = 36,
  label = 'Colour',
}: {
  value: string | undefined;
  onChange(hex: string): void;
  size?: number;
  label?: string;
}) {
  const colors = useColors();
  return (
    <View style={styles.colourGroup}>
      <Text style={[styles.label, { color: colors.secondary }]}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.swatches}>
        {deckSwatches.map((swatch) => {
          const checked = swatch.hex.toLowerCase() === value?.toLowerCase();
          return (
            <Pressable
              key={swatch.hex}
              accessibilityRole="radio"
              accessibilityLabel={swatch.name}
              accessibilityState={{ checked }}
              onPress={() => onChange(swatch.hex)}
              style={[
                { width: size, height: size, borderRadius: size / 2, backgroundColor: swatch.hex },
                checked && { borderWidth: 3, borderColor: colors.card, outlineColor: colors.ink, outlineWidth: 2, outlineStyle: 'solid' },
              ]}
            />
          );
        })}
      </View>
    </View>
  );
}

export function IconButton({
  label,
  onPress,
  children,
  style,
}: {
  label: string;
  onPress(): void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={[styles.iconButton, style]}>
      {children}
    </Pressable>
  );
}

export function Button({
  label,
  onPress,
  variant,
  disabled,
  pinned,
  style,
  icon,
}: {
  label: string;
  onPress(): void;
  variant: 'accent' | 'outline' | 'danger' | 'muted';
  disabled?: boolean;
  /** Keeps it low over what scrolls behind it, whatever its label and the phone's text size. */
  pinned?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: ReactNode;
}) {
  const colors = useColors();
  const look = {
    accent: { backgroundColor: colors.accent, color: colors.onAccent },
    outline: { backgroundColor: colors.card, color: colors.ink, borderColor: colors.border, borderWidth: 1 },
    danger: { backgroundColor: colors.danger, color: colors.card },
    muted: { backgroundColor: colors.sunken, color: colors.secondary },
  }[disabled ? 'muted' : variant];
  const { color, ...box } = look;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, box, style]}
    >
      {icon}
      <Text {...(pinned && { ...barText, numberOfLines: 2 })} style={[styles.buttonLabel, { color }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  colourGroup: {
    gap: 10,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  swatches: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    minHeight: 52,
    paddingVertical: 8,
    borderRadius: 16,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    flexShrink: 1,
    textAlign: 'center',
  },
});
