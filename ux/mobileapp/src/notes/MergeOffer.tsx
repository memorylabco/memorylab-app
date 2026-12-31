import type { ContentDocument } from '@memorylab/core';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { clozeAsShown } from '@/capture/draft';
import type { NoteFormState } from '@/capture/NoteForm';
import { PillButton } from '@/capture/parts';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MergeIcon } from '@/components/icons';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { appDatabase } from '@/storage/appDatabase';
import { contentChanged, useContent, useUserId, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { editNote, keepBothNotes, mergeNotes, mergeOffer, type Database } from '@memorylab/storage';

import { textOf, titleOf } from './notes';

type Props = {
  noteId: string;
  form: NoteFormState;
  /** Called with the note kept, once the note open has been merged into it. */
  onMerged(keptId: string): void;
};

const tagsOf = (note: ContentDocument) => (Array.isArray(note.tags) ? note.tags.filter((tag) => typeof tag === 'string') : []);

const failures = {
  merge: 'Memory Lab couldn’t merge these notes. Try again.',
  keep: 'Memory Lab couldn’t keep both notes. Try again.',
  unsaved: 'This note’s changes can’t be saved yet, so it can’t be merged.',
};

const shownOf = (note: ContentDocument) =>
  JSON.stringify([note.title, note.content, tagsOf(note), note.flashcard ?? null, note.cloze ?? null]);

/**
 * Asks whether to merge the note into the older note it repeats. Merge saves what the form holds, then shows what the
 * older note would become, and merges only that.
 */
export function MergeOffer({ noteId, form, onMerged }: Props) {
  const colors = useColors();
  const large = useLargeText();
  const write = useWrite();
  const userId = useUserId();
  const read = useCallback((db: Database, user: string) => mergeOffer(db, user, noteId), [noteId]);
  const offer = useContent(read);
  // The result as the dialog first showed it, so a change after can be pointed out.
  const [opened, setOpened] = useState<string | null>(null);
  const [failed, setFailed] = useState<keyof typeof failures | null>(null);
  if (!offer) return null;

  const keepBoth = () => {
    try {
      write((db, user) => keepBothNotes(db, user, offer.connection.id));
      setFailed(null);
    } catch {
      setFailed('keep');
    }
  };

  const startMerge = async () => {
    try {
      let current: typeof offer | undefined = offer;
      if (form.edited) {
        const fields = await form.fields();
        if (!fields) return setFailed('unsaved');
        current = write((db, user) => {
          editNote(db, user, noteId, fields);
          return mergeOffer(db, user, noteId);
        });
        form.saved();
      }
      setFailed(null);
      if (current) setOpened(shownOf(current.result));
    } catch {
      setFailed('merge');
    }
  };

  const merge = (shown: ContentDocument) => {
    try {
      onMerged(write((db, user) => mergeNotes(db, user, offer.connection.id, shown)).id);
    } catch {
      const now = read(appDatabase(), userId);
      // The notes changed unseen: the dialog shows the new result, and says so.
      if (now && shownOf(now.result) !== shownOf(shown)) return contentChanged();
      setOpened(null);
      if (now) setFailed('merge');
    }
  };

  const kept = titleOf(offer.kept);
  const merged = titleOf(offer.merged);
  const { result } = offer;
  const text = textOf(result);
  const tags = tagsOf(result);
  const { flashcard, cloze } = result;
  const cards = [
    ...(flashcard?.front || flashcard?.back ? [{ kind: 'Flashcard', text: `${flashcard.front} → ${flashcard.back}` }] : []),
    ...(cloze?.text ? [{ kind: 'Cloze', text: clozeAsShown(cloze.text) }] : []),
  ];

  return (
    <View accessibilityLabel="Merge offer" style={[styles.card, { borderColor: colors.link, backgroundColor: colors.accentTint }]}>
      <Text accessibilityRole="header" style={[styles.question, { color: colors.ink }]}>
        {`Merge with “${kept}”?`}
      </Text>
      {offer.connection.reason && <Text style={[styles.reason, { color: colors.onAccentTint }]}>{offer.connection.reason}</Text>}
      <View style={styles.buttons}>
        <PillButton label="Keep both" variant="plain" onPress={keepBoth} />
        <PillButton label="Merge…" onPress={() => void startMerge()} />
      </View>
      {failed && (
        <Text accessibilityRole="alert" style={[styles.failed, { color: colors.ink }]}>
          {failures[failed]}
        </Text>
      )}

      {opened !== null && (
        <ConfirmDialog
          icon={<MergeIcon color={colors.danger} size={24} />}
          title={`Merge into “${kept}”?`}
          message={`“${merged}” is deleted. Its connections and links move to “${kept}”.`}
          confirm="Merge"
          cancel="Cancel"
          backdropLabel="Don’t merge"
          onConfirm={() => merge(result)}
          onCancel={() => setOpened(null)}
        >
          {shownOf(result) !== opened && (
            <Text accessibilityRole="alert" style={[styles.failed, { color: colors.ink }]}>
              These notes changed. The merge now reads as below.
            </Text>
          )}
          <View
            accessibilityLabel="The merged note"
            style={[styles.preview, { borderColor: colors.border, backgroundColor: colors.background }]}
          >
            <Text style={[styles.previewTitle, { color: colors.ink }]}>{titleOf(result)}</Text>
            {text !== '' && <Text style={[styles.previewText, { color: colors.ink }]}>{text}</Text>}
            {cards.map((card) => (
              <View key={card.kind} style={[styles.cardRow, large && stacked]}>
                <Text style={[styles.cardKind, { color: colors.onAccentTint, backgroundColor: colors.accentTint }]}>{card.kind}</Text>
                <Text style={[styles.previewText, !large && styles.cardText, { color: colors.ink }]}>{card.text}</Text>
              </View>
            ))}
            {tags.length > 0 && (
              <Text style={[styles.previewTags, { color: colors.secondary }]}>{tags.map((tag) => `#${tag}`).join(' ')}</Text>
            )}
          </View>
        </ConfirmDialog>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 6,
    borderWidth: 1,
    borderRadius: 16,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  question: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 16,
  },
  reason: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 4,
  },
  failed: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  preview: {
    gap: 6,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
  },
  previewTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  previewText: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardKind: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cardText: {
    flex: 1,
  },
  previewTags: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
});
