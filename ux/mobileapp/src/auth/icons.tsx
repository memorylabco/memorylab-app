import { StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { Text } from '@/components/Text';
import { fonts } from '@/theme';

import { colors } from './ui';

export function Logo() {
  return (
    <View style={styles.logo} accessibilityRole="image" accessibilityLabel="Memory Lab logo">
      <Svg width={70} height={70} viewBox="0 0 100 100" fill="none" stroke={colors.accent} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M14 64 A36 36 0 0 1 86 58 Q86 76 76 88" />
        <Path d="M27 64 A23 23 0 0 1 73 60 Q73 76 76 88" />
        <Path d="M40 64 A10 10 0 0 1 60 62 Q62 76 76 88" />
      </Svg>
    </View>
  );
}

export function AppleIcon() {
  return (
    <Svg width={18} height={20} viewBox="0 0 18 20" fill={colors.background}>
      <Path d="M14.6 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9C4 4.8 2.3 5.8 1.4 7.4c-1.9 3.3-.5 8.1 1.3 10.8.9 1.3 1.9 2.7 3.3 2.7 1.3-.1 1.8-.9 3.4-.9 1.6 0 2 .9 3.4.8 1.4 0 2.3-1.3 3.2-2.6 1-1.5 1.4-2.9 1.4-3-.1 0-2.8-1.1-2.8-4.6zM12 2.9c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z" />
    </Svg>
  );
}

export function GoogleIcon() {
  return (
    <View style={styles.google}>
      <Text style={styles.googleLetter}>G</Text>
    </View>
  );
}

export function MailIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colors.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={3} y={5} width={18} height={14} rx={2} />
      <Path d="M3 7l9 6 9-6" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  logo: { width: 96, height: 96, borderRadius: 26, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  google: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  googleLetter: { color: colors.background, fontFamily: fonts.display, fontSize: 13 },
});
