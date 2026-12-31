import type { ContentDocument } from '@memorylab/core';
import { archivedNotes, getDocument, restoreNote, type Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PillButton } from '@/capture/parts';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { dayLabel, titleOf, ungrouped } from '@/notes/notes';
import { useToday } from '@/revise/useToday';
import { useContent, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { plural } from './library';

type NoteDeck = { title: string; archived: boolean };

/** A note's deck, or none where it was deleted or never reached this phone. */
export function deckOf(db: Database, userId: string, note: ContentDocument): NoteDeck | undefined {
  const deck = typeof note.topicId === 'string' ? getDocument(db, userId, note.topicId) : undefined;
  if (deck?.contentType !== 'deck') return undefined;
  return { title: typeof deck.title === 'string' && deck.title.trim() ? deck.title : 'Untitled deck', archived: deck.isArchived === true };
}

/** Where a restored note went, to follow "restored". */
export const restoredTo = (deck: NoteDeck | undefined) =>
  deck?.archived ? `to ${deck.title}. It won’t come up for revision until ${deck.title} is restored.` : `to ${deck?.title ?? ungrouped}.`;

// No write records when a note was archived, so its last write, the archive itself unless it was edited since, stands in.
const archivedAt = (note: ContentDocument) => (typeof note.updatedAt === 'number' ? note.updatedAt : 0);

const read = (db: Database, userId: string) =>
  archivedNotes(db, userId)
    .sort((a, b) => archivedAt(b) - archivedAt(a) || a.id.localeCompare(b.id))
    .map((note) => ({ id: note.id, title: titleOf(note), deck: deckOf(db, userId, note), archivedAt: archivedAt(note) }));

/** The archived notes, each with a way to bring it back. `children` shows where there are none. */
export function ArchivedNotes({ children }: { children: ReactNode }) {
  const colors = useColors();
  const large = useLargeText();
  const router = useRouter();
  const write = useWrite();
  const today = useToday();
  const notes = useContent(read);
  const [said, setSaid] = useState<string | null>(null);

  const restore = ({ id, title, deck }: (typeof notes)[number]) => {
    try {
      write((db, userId) => restoreNote(db, userId, id));
      setSaid(`${title} restored ${restoredTo(deck)}`);
    } catch {
      setSaid(`Memory Lab couldn’t restore ${title}. Try again.`);
    }
  };

  return (
    <>
      {said && (
        <Text accessibilityRole="alert" style={[styles.said, { color: colors.onAccentTint, backgroundColor: colors.accentTint }]}>
          {said}
        </Text>
      )}
      {notes.length === 0 && children}
      {notes.length > 0 && (
        <View accessibilityLabel="Archived notes" style={styles.section}>
          <View style={[styles.sectionHeader, large && stacked]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.secondary }]}>
              Notes
            </Text>
            <Text style={[styles.meta, { color: colors.secondary }]}>{plural(notes.length, 'note')}</Text>
          </View>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {notes.map((note, index) => {
              const deck = note.deck?.title ?? ungrouped;
              const when = `Archived ${dayLabel(note.archivedAt, today.getTime())}`;
              return (
                <View
                  key={note.id}
                  style={[styles.row, large && stacked, index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
                >
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={`${note.title}, ${deck}, ${when}`}
                    onPress={() => router.push({ pathname: '/note/[id]', params: { id: note.id } })}
                    style={[styles.open, !large && styles.grow]}
                  >
                    <Text numberOfLines={2} style={[styles.title, { color: colors.ink }]}>
                      {note.title}
                    </Text>
                    <Text style={[styles.meta, { color: colors.secondary }]}>{`${deck} · ${when}`}</Text>
                  </Pressable>
                  <PillButton
                    label="Restore"
                    accessibilityLabel={`Restore ${note.title}`}
                    variant="outline"
                    onPress={() => restore(note)}
                  />
                </View>
              );
            })}
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  said: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    padding: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 64,
  },
  open: {
    minHeight: 44,
    justifyContent: 'center',
  },
  grow: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
});
