import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ReviseIcon, TrashIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

type Props = {
  title: string;
  revising: boolean;
  /** When the note next comes up, or why it doesn't. */
  review?: string;
  onRevising(revising: boolean): void;
  archived: boolean;
  /** Where the note went, once it was restored here. */
  restored: string | null;
  onArchived(archived: boolean): void;
  onDelete(): void;
};

const couldNot = {
  stop: 'stop revising',
  resume: 'resume revising',
  archive: 'archive',
  restore: 'restore',
  delete: 'delete',
};

type Action = keyof typeof couldNot;

export function NoteActions({ title, revising, review, onRevising, archived, restored, onArchived, onDelete }: Props) {
  const colors = useColors();
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState<Action | null>(null);
  const detail = review ?? (revising ? undefined : 'Not in revision');
  const toggle = revising ? 'stop' : 'resume';
  const file = archived ? 'restore' : 'archive';
  const fileLabel = archived ? 'Restore note' : 'Archive note';
  const attempt = (action: Action, change: () => void) => {
    try {
      change();
      setFailed(null);
    } catch {
      setFailed(action);
    }
  };
  const failure = (action: Action) =>
    failed === action && (
      <Text accessibilityRole="alert" style={[styles.said, { color: colors.ink, backgroundColor: colors.accentTint }]}>
        {`Memory Lab couldn’t ${couldNot[action]} this note. Try again.`}
      </Text>
    );

  return (
    <View style={[styles.actions, { borderColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={revising ? 'Stop revising' : 'Resume revising'}
        accessibilityValue={{ text: detail }}
        onPress={() => attempt(toggle, () => onRevising(!revising))}
        style={[styles.item, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <ReviseIcon color={colors.ink} size={20} />
        <View style={styles.text}>
          <Text style={[styles.label, { color: colors.ink }]}>{revising ? 'Stop revising' : 'Resume revising'}</Text>
          {detail && <Text style={[styles.detail, { color: colors.secondary }]}>{detail}</Text>}
        </View>
      </Pressable>
      {failure(toggle)}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fileLabel}
        onPress={() => attempt(file, () => onArchived(!archived))}
        style={[styles.item, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <ArchiveIcon color={colors.ink} />
        <Text style={[styles.label, { color: colors.ink }]}>{fileLabel}</Text>
      </Pressable>
      {failure(file)}
      {restored && (
        <Text accessibilityRole="alert" style={[styles.said, { color: colors.ink, backgroundColor: colors.accentTint }]}>
          {restored}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete note…"
        onPress={() => setConfirming(true)}
        style={[styles.item, { backgroundColor: colors.dangerTint, borderColor: colors.dangerBorder }]}
      >
        <TrashIcon color={colors.danger} />
        <Text style={[styles.label, styles.danger, { color: colors.danger }]}>Delete note…</Text>
      </Pressable>
      {failure('delete')}

      {confirming && (
        <ConfirmDialog
          icon={<TrashIcon color={colors.danger} size={24} />}
          title={`Delete “${title.trim() || 'Untitled note'}”?`}
          message="The note and its cards are deleted from every device, and leave your revision schedule."
          confirm="Delete note"
          cancel="Cancel"
          backdropLabel="Keep note"
          onConfirm={() => {
            setConfirming(false);
            attempt('delete', onDelete);
          }}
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
    flexShrink: 1,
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
  said: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
});
