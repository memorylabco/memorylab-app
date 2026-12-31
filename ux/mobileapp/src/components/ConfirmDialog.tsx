import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { fonts, useColors } from '@/theme';

type Props = {
  icon: ReactNode;
  title: string;
  message: string;
  confirm: string;
  cancel: string;
  /** Names the backdrop for screen readers, which otherwise skip it. */
  backdropLabel?: string;
  onConfirm(): void;
  onCancel(): void;
  /** Shown over a form that is in a Modal, without one of its own: iOS leaves a blank screen when two close together. */
  inModal?: boolean;
  /** Shown below the message, such as what the action will leave. */
  children?: ReactNode;
};

/** Asks before a destructive action, which takes the danger button. */
export function ConfirmDialog({ icon, title, message, confirm, cancel, backdropLabel, onConfirm, onCancel, inModal, children }: Props) {
  const colors = useColors();
  const dialog = (
    <View accessibilityViewIsModal style={[styles.centre, inModal && StyleSheet.absoluteFill]}>
      <Pressable
        accessible={backdropLabel !== undefined}
        accessibilityRole="button"
        accessibilityLabel={backdropLabel}
        importantForAccessibility={backdropLabel === undefined ? 'no' : 'auto'}
        onPress={onCancel}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
      />
      <View accessibilityRole="alert" style={[styles.alert, { backgroundColor: colors.card }]}>
        {/* Long text scrolls, so the buttons stay on screen. */}
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
          <View style={[styles.icon, { backgroundColor: colors.dangerTint }]}>{icon}</View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            {title}
          </Text>
          <Text style={[styles.message, { color: colors.onChip }]}>{message}</Text>
          {children}
        </ScrollView>
        <View style={styles.buttons}>
          <Button label={confirm} variant="danger" onPress={onConfirm} />
          <Button label={cancel} variant="outline" onPress={onCancel} />
        </View>
      </View>
    </View>
  );
  if (inModal) return dialog;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      {dialog}
    </Modal>
  );
}

const styles = StyleSheet.create({
  centre: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  body: {
    gap: 14,
  },
  alert: {
    borderRadius: 28,
    padding: 24,
    gap: 14,
    maxWidth: 420,
    maxHeight: '100%',
    flexShrink: 1,
    width: '100%',
    alignSelf: 'center',
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 23,
  },
  buttons: {
    gap: 10,
    paddingTop: 6,
  },
});
