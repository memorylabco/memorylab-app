import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ReviseIcon, TrashIcon } from '@/components/icons';
import { fonts, useColors } from '@/theme';

type Props = {
  title: string;
  revising: boolean;
  onRevising(revising: boolean): void;
  onArchive(): void;
  onDelete(): void;
};

export function NoteActions({ title, revising, onRevising, onArchive, onDelete }: Props) {
  const colors = useColors();
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState<'stop' | 'resume' | null>(null);
  const toggle = revising ? 'stop' : 'resume';
  const toggleRevising = () => {
    try {
      onRevising(!revising);
      setFailed(null);
    } catch {
      setFailed(toggle);
    }
  };

  return (
    <View style={[styles.actions, { borderColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={revising ? 'Stop revising' : 'Resume revising'}
        onPress={toggleRevising}
        style={[styles.item, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <ReviseIcon color={colors.ink} size={20} />
        <View style={styles.text}>
          <Text style={[styles.label, { color: colors.ink }]}>{revising ? 'Stop revising' : 'Resume revising'}</Text>
          {!revising && (
            <Text style={[styles.detail, { color: colors.secondary }]}>Not in revision</Text>
          )}
        </View>
      </Pressable>
      {failed === toggle && (
        <Text accessibilityRole="alert" style={[styles.saveFailed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
          {`Memory Lab couldn’t ${failed} revising this note. Try again.`}
        </Text>
      )}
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
    minHeight: 52,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 16,
  },
  text: {
    flex: 1,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  detail: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  danger: {
    fontFamily: fonts.bodyBold,
  },
  saveFailed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
});
