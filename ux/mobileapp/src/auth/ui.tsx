import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useKeyboardLift } from '@/components/keyboardLift';
import { useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { fonts, light } from '@/theme';

// The sign-in screens are dark in both light and dark mode, so most of their colours are their own.
export const colors = {
  background: '#1C1A17',
  surface: '#2E2A25',
  border: '#4A443D',
  text: '#FFFFFF',
  muted: '#CFC9C0',
  faint: '#B5ADA3',
  accent: light.accent,
  error: '#FF8A7A',
};

export function AuthScreen({ children }: { children: ReactNode }) {
  const large = useLargeText();
  const aboveKeyboard = useKeyboardLift();
  return (
    <SafeAreaView style={styles.screen} onLayout={aboveKeyboard.onContainerLayout}>
      <StatusBar style="light" />
      <View style={[styles.aboveKeyboard, { paddingBottom: aboveKeyboard.lift }]} onLayout={aboveKeyboard.onLayout}>
        <ScrollView
          contentContainerStyle={[styles.content, large && styles.largeContent, aboveKeyboard.lift > 0 && styles.raised]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {children}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

type ButtonProps = {
  label: string;
  onPress(): void;
  variant?: 'light' | 'filled' | 'outline';
  icon?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
};

export function AuthButton({ label, onPress, variant = 'outline', icon, busy, disabled }: ButtonProps) {
  const light = variant === 'light';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, styles[variant], pressed && styles.pressed, disabled && !busy && styles.disabled]}
    >
      {busy ? <ActivityIndicator color={light ? colors.background : colors.text} /> : icon}
      <Text style={[styles.buttonLabel, light && { color: colors.background }]}>{label}</Text>
    </Pressable>
  );
}

export function EmailField(props: TextInputProps) {
  return (
    <TextField
      accessibilityLabel="Email address"
      autoCapitalize="none"
      autoComplete="email"
      autoCorrect={false}
      inputMode="email"
      keyboardType="email-address"
      placeholder="you@example.com"
      placeholderTextColor={colors.faint}
      textContentType="emailAddress"
      style={styles.input}
      {...props}
    />
  );
}

export function PasswordField(props: TextInputProps) {
  return (
    <TextField
      accessibilityLabel="Password"
      autoCapitalize="none"
      autoComplete="current-password"
      autoCorrect={false}
      placeholder="Password"
      placeholderTextColor={colors.faint}
      secureTextEntry
      textContentType="password"
      style={styles.input}
      {...props}
    />
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="alert" style={styles.error}>
      {children}
    </Text>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 24, paddingBottom: 16 },
  aboveKeyboard: { flex: 1 },
  content: { flexGrow: 1 },
  raised: { paddingBottom: 12 },
  largeContent: { gap: 28 },
  body: { flexGrow: 1, justifyContent: 'center', gap: 28 },
  actions: { gap: 12 },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 38, lineHeight: 44, letterSpacing: -1 },
  heading: { color: colors.text, fontFamily: fonts.display, fontSize: 28, lineHeight: 34 },
  text: { color: colors.muted, fontFamily: fonts.body, fontSize: 16, lineHeight: 24 },
  small: { color: colors.faint, fontFamily: fonts.body, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 8 },
  link: { color: colors.text, textDecorationLine: 'underline' },
  button: {
    minHeight: 54,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  light: { backgroundColor: colors.text },
  filled: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  outline: { borderWidth: 1, borderColor: colors.border },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.4 },
  buttonLabel: { color: colors.text, fontFamily: fonts.bodyBold, fontSize: 16, flexShrink: 1, textAlign: 'center' },
  input: {
    minHeight: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    paddingHorizontal: 16,
  },
  error: { color: colors.error, fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
});
