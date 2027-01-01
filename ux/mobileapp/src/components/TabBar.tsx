import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/Text';
import { useNewNote } from '@/studyAi/newNote';
import { CannotSync } from '@/sync/CannotSync';
import { fonts, useColors, useIsTablet } from '@/theme';
import { LogoMark, PlusIcon } from './icons';
import { barText } from './largeText';

const phoneBarContentHeight = 54;

export function phoneTabBarHeight(bottomInset: number) {
  return 8 + phoneBarContentHeight + Math.max(bottomInset, 8);
}

let noticeHeight = 0;
const listeners = new Set<() => void>();

function setNoticeHeight(height: number) {
  noticeHeight = height;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** How far the phone's tab bar reaches up the screen, with what is said above it. */
export function usePhoneBarsHeight() {
  const { bottom } = useSafeAreaInsets();
  return phoneTabBarHeight(bottom) + useSyncExternalStore(subscribe, () => noticeHeight);
}

export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isTablet = useIsTablet();
  const newNote = useNewNote();

  const items = state.routes.map((route, index) => {
    const { options } = descriptors[route.key];
    const label = options.title ?? route.name;
    const focused = state.index === index;
    const color = focused ? colors.onAccentTint : colors.secondary;
    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) {
        navigateToTab(route.key);
      }
    };
    const icon = options.tabBarIcon?.({ focused, color, size: isTablet ? 20 : 22 });

    if (isTablet) {
      return (
        <Pressable
          key={route.key}
          accessibilityRole="tab"
          accessibilityLabel={label}
          accessibilityState={{ selected: focused }}
          onPress={onPress}
          style={[styles.sideItem, focused && { backgroundColor: colors.accentTint }]}
        >
          {icon}
          <Text
            {...barText}
            style={[
              styles.sideLabel,
              { color: focused ? colors.ink : colors.secondary },
              { fontFamily: focused ? fonts.bodyBold : fonts.bodySemiBold },
            ]}
          >
            {label}
          </Text>
        </Pressable>
      );
    }

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: focused }}
        onPress={onPress}
        style={styles.phoneItem}
      >
        <View style={styles.icon}>
          {/* Android can draw a view whose background changes with square corners, so this one is made anew instead. */}
          {focused && <View key={colors.accentTint} style={[styles.pill, { backgroundColor: colors.accentTint }]} />}
          {icon}
        </View>
        <Text
          {...barText}
          numberOfLines={1}
          style={[
            styles.phoneLabel,
            { color: focused ? colors.ink : colors.secondary },
            { fontFamily: focused ? fonts.bodyBold : fonts.bodySemiBold },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  });

  if (isTablet) {
    return (
      <View
        style={[
          styles.sidebar,
          {
            backgroundColor: colors.tabBar,
            borderRightColor: colors.border,
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
          },
        ]}
      >
        <View style={styles.brand}>
          <LogoMark />
          <Text {...barText} style={[styles.brandName, { color: colors.ink }]}>Memory Lab</Text>
        </View>
        {items}
        <View style={styles.spacer} />
        <CannotSync />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New note"
          onPress={newNote}
          style={[styles.sideNewNote, { backgroundColor: colors.plus }]}
        >
          <PlusIcon color={colors.onPlus} size={18} />
          <Text {...barText} style={[styles.sideNewNoteLabel, { color: colors.onPlus }]}>New note</Text>
        </Pressable>
      </View>
    );
  }

  const middle = items.length / 2;
  return (
    <>
      <View onLayout={(event) => setNoticeHeight(event.nativeEvent.layout.height)}>
        <CannotSync strip />
      </View>
      <View
        style={[
          styles.phoneBar,
          {
            backgroundColor: colors.tabBar,
            borderTopColor: colors.border,
            height: phoneTabBarHeight(insets.bottom),
            paddingBottom: Math.max(insets.bottom, 8),
          },
        ]}
      >
        {items.slice(0, middle)}
        <View style={styles.phoneItem}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New note"
            hitSlop={{ left: 6, right: 6 }}
            onPress={newNote}
            style={[styles.plus, { backgroundColor: colors.plus }]}
          >
            <PlusIcon color={colors.onPlus} size={24} />
          </Pressable>
        </View>
        {items.slice(middle)}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  phoneBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  phoneItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  icon: {
    width: 56,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    ...StyleSheet.absoluteFill,
    borderRadius: 15,
  },
  phoneLabel: {
    fontSize: 11,
  },
  plus: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebar: {
    width: 232,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    gap: 6,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingBottom: 20,
  },
  brandName: {
    fontFamily: fonts.display,
    fontSize: 18,
  },
  sideItem: {
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
  },
  sideLabel: {
    fontSize: 15,
  },
  spacer: {
    flex: 1,
  },
  sideNewNote: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sideNewNoteLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
});
