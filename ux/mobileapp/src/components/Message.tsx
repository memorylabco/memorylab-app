import { useEffect, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';

import { fonts, useColors } from '@/theme';
import { barText } from './largeText';
import { phoneTabBarHeight } from './TabBar';
import { Text } from './Text';

type Shown = { text: string; onUndo?: () => void };

let shown: Shown | null = null;
const listeners = new Set<() => void>();

function show(next: Shown | null) {
  shown = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const longest = 60;

function short(title: string) {
  const characters = [...title];
  return characters.length > longest ? `${characters.slice(0, longest).join('').trimEnd()}…` : title;
}

/** Says something was archived, on whichever screen shows, with Undo. It replaces any message before it. */
export function sayArchived(title: string, bringBack: () => void, consequence = '') {
  const name = short(title);
  show({
    text: `${name} archived.${consequence && ` ${consequence}`}`,
    onUndo: () => {
      try {
        bringBack();
        show(null);
      } catch {
        show({ text: `Memory Lab couldn’t bring ${name} back. It’s in Decks, under Archived.` });
      }
    },
  });
}

const lasts = 5_000;
const lastsWhenReadOut = 20_000;

/** The message there is to show, above every screen, clear of + and of a revision card's buttons. */
export function Message() {
  const message = useSyncExternalStore(subscribe, () => shown);
  const colors = useColors();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!message) return;
    let timer = setTimeout(() => show(null), lasts);
    let here = true;
    AccessibilityInfo.announceForAccessibility(message.text);
    void AccessibilityInfo.isScreenReaderEnabled().then((reading) => {
      if (!reading || !here) return;
      clearTimeout(timer);
      timer = setTimeout(() => show(null), lastsWhenReadOut);
    });
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [message]);
  useEffect(() => () => show(null), []);

  if (!message) return null;
  const box = (
    <View pointerEvents="box-none" style={[styles.place, { bottom: phoneTabBarHeight(insets.bottom) + 88 }]}>
      <View accessibilityLabel="Message from Memory Lab" style={[styles.message, { backgroundColor: colors.plus, shadowColor: colors.shadow }]}>
        <Text {...barText} style={[styles.text, { color: colors.onPlus }]}>
          {message.text}
        </Text>
        {message.onUndo && (
          <Pressable accessibilityRole="button" onPress={message.onUndo} hitSlop={8} style={styles.undo}>
            <Text {...barText} style={[styles.undoText, { color: colors.onPlus }]}>
              Undo
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
  // iOS draws a modal screen over the rest of the app, this included, unless it has a window of its own.
  return Platform.OS === 'ios' ? <FullWindowOverlay>{box}</FullWindowOverlay> : box;
}

const styles = StyleSheet.create({
  place: {
    position: 'absolute',
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  message: {
    width: '100%',
    maxWidth: 420,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
    paddingLeft: 16,
    paddingRight: 6,
    borderRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 1,
    shadowRadius: 10,
    elevation: 8,
  },
  text: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    paddingVertical: 6,
  },
  undo: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  undoText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    textDecorationLine: 'underline',
  },
});
