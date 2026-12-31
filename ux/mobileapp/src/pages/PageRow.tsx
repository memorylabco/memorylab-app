import { useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';

import { cardRow, type Place } from '@/components/cardRow';
import { ChevronIcon, PageIcon } from '@/components/icons';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

// Deeper pages stop moving in, so their titles keep room to read.
const deepest = 5;

type Props = { id: string; title: string; place: Place; depth?: number; parent?: string };

export function PageRow({ id, title, place, depth = 0, parent }: Props) {
  const colors = useColors();
  const router = useRouter();
  const large = useLargeText();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={parent === undefined ? title : `${title}, in ${parent}`}
      onPress={() => router.push({ pathname: '/page/[id]', params: { id } })}
      style={[styles.row, large && stacked, cardRow(place, colors), { paddingLeft: 16 + Math.min(depth, deepest) * 20 }]}
    >
      <PageIcon color={colors.secondary} />
      <Text style={[styles.title, !large && styles.grow, { color: colors.ink }]}>{title}</Text>
      {!large && <ChevronIcon color={colors.secondary} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 50,
    paddingVertical: 12,
    paddingRight: 16,
  },
  grow: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
});
