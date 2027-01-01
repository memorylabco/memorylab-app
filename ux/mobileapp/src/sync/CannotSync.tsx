import { usePathname, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { WarningIcon } from '@/components/icons';
import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { fonts, useColors } from '@/theme';
import { useSyncState } from './syncState';

/** Says that syncing keeps failing, while it does, and opens Profile, which says what is waiting. `strip` is for the width of a phone. */
export function CannotSync({ strip = false }: { strip?: boolean }) {
  const colors = useColors();
  const router = useRouter();
  const { failing } = useSyncState();
  // Profile's own card says more.
  const onProfile = usePathname() === '/profile';
  if (!failing || onProfile) return null;
  const saved = `Your notes are saved on this ${deviceName()}.`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Can’t sync. ${saved}`}
      accessibilityLiveRegion="polite"
      onPress={() => router.navigate('/profile')}
      style={[
        strip ? styles.strip : styles.box,
        { backgroundColor: colors.card, borderColor: strip ? colors.border : colors.strongBorder },
      ]}
    >
      <WarningIcon color={colors.ink} size={20} />
      <View style={strip ? styles.stripText : styles.text}>
        <Text {...barText} style={[styles.title, { color: colors.ink }]}>Can’t sync</Text>
        <Text {...barText} style={[styles.detail, { color: colors.secondary }]}>{saved}</Text>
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
  strip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 4,
    paddingHorizontal: 20,
  },
  text: {
    flex: 1,
  },
  stripText: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
  },
  title: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
  },
  detail: {
    flexShrink: 1,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
});
