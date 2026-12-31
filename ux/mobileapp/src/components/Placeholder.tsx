import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/Text';
import { fonts, useColors, useIsTablet } from '@/theme';

export function PlaceholderScreen({
  title,
  message,
  brand,
}: {
  title: string;
  message: string;
  brand?: ReactNode;
}) {
  const colors = useColors();
  const isTablet = useIsTablet();

  return (
    <SafeAreaView
      edges={isTablet ? ['top', 'bottom', 'right'] : ['top']}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <View style={styles.list}>
        <View style={styles.titleRow}>
          {brand}
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            {title}
          </Text>
        </View>
        <Text style={[styles.message, { color: colors.secondary }]}>{message}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  list: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
  },
});
