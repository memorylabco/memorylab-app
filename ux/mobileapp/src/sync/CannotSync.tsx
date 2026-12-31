import { usePathname, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { WarningIcon } from '@/components/icons';
import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import { useSyncState } from './syncState';

/** Says that syncing keeps failing, while it does, and opens Profile, which says what is waiting. */
export function CannotSync({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const router = useRouter();
  const { failing } = useSyncState();
  // Profile's own card says more.
  const onProfile = usePathname() === '/profile';
  if (!failing || onProfile) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Can’t sync. Your notes are saved on this phone."
      accessibilityLiveRegion="polite"
      onPress={() => router.navigate('/profile')}
      style={[styles.box, { backgroundColor: colors.card, borderColor: colors.strongBorder }, style]}
    >
      <WarningIcon color={colors.ink} size={20} />
      <View style={styles.text}>
        <Text {...barText} style={[styles.title, { color: colors.ink }]}>Can’t sync</Text>
        <Text {...barText} style={[styles.detail, { color: colors.secondary }]}>Your notes are saved on this phone.</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  text: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
  },
  detail: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
});
