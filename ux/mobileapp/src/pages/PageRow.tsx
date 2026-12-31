import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { cardRow, type Place } from '@/components/cardRow';
import { ChevronIcon, PageIcon } from '@/components/icons';
import { fonts, useColors } from '@/theme';

// Deeper pages stop moving in, so their titles keep room to read.
const deepest = 5;

type Props = { id: string; title: string; place: Place; depth?: number; parent?: string };

export function PageRow({ id, title, place, depth = 0, parent }: Props) {
  const colors = useColors();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={parent === undefined ? title : `${title}, in ${parent}`}
      onPress={() => router.push({ pathname: '/page/[id]', params: { id } })}
      style={[styles.row, cardRow(place, colors), { paddingLeft: 16 + Math.min(depth, deepest) * 20 }]}
    >
      <PageIcon color={colors.secondary} />
      <Text style={[styles.title, { color: colors.ink }]}>{title}</Text>
      <ChevronIcon color={colors.secondary} />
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
  title: {
    flex: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
});
