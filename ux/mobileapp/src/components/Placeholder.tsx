import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fonts, useColors, useIsTablet } from '@/theme';

export function PlaceholderScreen({
  title,
  message,
  brand,
  detail,
}: {
  title: string;
  message: string;
  brand?: ReactNode;
  detail?: string;
}) {
  const colors = useColors();
  const isTablet = useIsTablet();

  const list = (
    <View style={styles.list}>
      <View style={styles.titleRow}>
        {brand}
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          {title}
        </Text>
      </View>
      <Text style={[styles.message, { color: colors.secondary }]}>{message}</Text>
    </View>
  );

  return (
    <SafeAreaView
      edges={isTablet ? ['top', 'bottom', 'right'] : ['top']}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      {isTablet && detail ? (
        <View style={styles.panes}>
          <View style={[styles.listPane, { borderRightColor: colors.border }]}>{list}</View>
          <View style={styles.detailPane}>
            <Text style={[styles.message, { color: colors.secondary }]}>{detail}</Text>
          </View>
        </View>
      ) : (
        list
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  panes: {
    flex: 1,
    flexDirection: 'row',
  },
  listPane: {
    width: 360,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  detailPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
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
