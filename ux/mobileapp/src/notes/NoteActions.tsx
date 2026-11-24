import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { TrashIcon } from '@/components/icons';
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
        <ConfirmDialog
          icon={<TrashIcon color={colors.danger} size={24} />}
          title={`Delete “${title.trim() || 'Untitled note'}”?`}
          message="The note and its cards are deleted from every device, and leave your revision schedule."
          confirm="Delete note"
          cancel="Cancel"
          backdropLabel="Keep note"
          onConfirm={onDelete}
          onCancel={() => setConfirming(false)}
        />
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
});
