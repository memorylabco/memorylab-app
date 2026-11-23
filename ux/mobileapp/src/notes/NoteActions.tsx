import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { TrashIcon } from '@/components/icons';
import { Button } from '@/decks/ui';
import { fonts, useColors } from '@/theme';

type Props = {
  title: string;
  onArchive(): void;
  onDelete(): void;
};

export function NoteActions({ title, onArchive, onDelete }: Props) {
  const colors = useColors();
  const [confirming, setConfirming] = useState(false);

  return (
    <View style={[styles.actions, { borderColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Archive note"
        onPress={onArchive}
        style={[styles.item, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <ArchiveIcon color={colors.ink} />
        <Text style={[styles.label, { color: colors.ink }]}>Archive note</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete note…"
        onPress={() => setConfirming(true)}
        style={[styles.item, { backgroundColor: colors.dangerTint, borderColor: colors.dangerBorder }]}
      >
        <TrashIcon color={colors.danger} />
        <Text style={[styles.label, styles.danger, { color: colors.danger }]}>Delete note…</Text>
      </Pressable>

      {confirming && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setConfirming(false)}>
          <View style={styles.centre}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Keep note"
              onPress={() => setConfirming(false)}
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
            />
            <View accessibilityRole="alert" style={[styles.alert, { backgroundColor: colors.card }]}>
              <View style={[styles.alertIcon, { backgroundColor: colors.dangerTint }]}>
                <TrashIcon color={colors.danger} size={24} />
              </View>
              <Text accessibilityRole="header" style={[styles.alertTitle, { color: colors.ink }]}>
                Delete “{title.trim() || 'Untitled note'}”?
              </Text>
              <Text style={[styles.alertBody, { color: colors.onChip }]}>
                The note and its cards are deleted from every device, and leave your revision schedule.
              </Text>
              <View style={styles.alertButtons}>
                <Button label="Delete note" variant="danger" onPress={onDelete} />
                <Button label="Cancel" variant="outline" onPress={() => setConfirming(false)} />
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

function ArchiveIcon({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M3 4h18v4H3z" />
      <Path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8" />
      <Path d="M10 12h4" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  item: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 16,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  danger: {
    fontFamily: fonts.bodyBold,
  },
  centre: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  alert: {
    borderRadius: 28,
    padding: 24,
    gap: 14,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  alertIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
  },
  alertBody: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 23,
  },
  alertButtons: {
    gap: 10,
    paddingTop: 6,
  },
});
