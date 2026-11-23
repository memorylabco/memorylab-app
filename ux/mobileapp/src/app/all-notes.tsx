import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { goBack } from '@/components/goBack';
import { BackIcon, SearchIcon } from '@/components/icons';
import { NoteList, type NoteRowData } from '@/components/NoteList';
import { cardsLabel, deckTitle, deckTitles, editedLabel, snippet, textOf, titleOf } from '@/notes/notes';
import { allNotes } from '@/storage/content';
import type { Database } from '@/storage/database';
import { useStored } from '@/storage/useStored';
import { fonts, useColors } from '@/theme';

type Row = NoteRowData & { ungrouped: boolean };

function rows(db: Database, userId: string): Row[] {
  const titles = deckTitles(db, userId);
  const now = Date.now();
  return allNotes(db, userId)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map((note) => ({
      id: note.id,
      title: titleOf(note),
      snippet: snippet(textOf(note), ''),
      meta: cardsLabel(note),
      edited: editedLabel(note.updatedAt, now),
      ungrouped: deckTitle(note, titles) === undefined,
    }));
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        selected ? { backgroundColor: colors.ink } : { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
      ]}
    >
      <Text style={[styles.chipText, { color: selected ? colors.background : colors.ink }, selected && styles.chipSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function AllNotesScreen() {
  const colors = useColors();
  const router = useRouter();
  const [onlyUngrouped, setOnlyUngrouped] = useState(false);
  const notes = useStored(rows);

  if (!notes) return <View style={[styles.screen, { backgroundColor: colors.background }]} />;

  const ungroupedNotes = notes.filter((note) => note.ungrouped);
  const shown = onlyUngrouped ? ungroupedNotes : notes;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to decks" onPress={() => goBack(router, '/decks')} style={styles.navButton}>
          <BackIcon color={colors.ink} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Search notes" onPress={() => router.push('/search')} style={styles.navButton}>
          <SearchIcon color={colors.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            All notes
          </Text>
          <Text style={[styles.sort, { color: colors.secondary }]}>Recently edited</Text>
        </View>
        <View style={styles.chips}>
          <Chip label={`All · ${notes.length}`} selected={!onlyUngrouped} onPress={() => setOnlyUngrouped(false)} />
          <Chip label={`Ungrouped · ${ungroupedNotes.length}`} selected={onlyUngrouped} onPress={() => setOnlyUngrouped(true)} />
        </View>
        {onlyUngrouped && (
          <View style={[styles.hint, { backgroundColor: colors.accentTint }]}>
            <Text style={[styles.hintText, { color: colors.onAccentTint }]}>
              Ungrouped notes still come up for revision. Move them into a deck to keep things tidy.
            </Text>
          </View>
        )}
        {shown.length > 0 ? (
          <NoteList notes={shown} snippetLines={1} />
        ) : (
          <Text style={[styles.message, { color: colors.secondary }]}>
            {onlyUngrouped ? 'Every note is in a deck.' : 'No notes yet.'}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  nav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  navButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 24,
    gap: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  sort: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  chips: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  chipSelected: {
    fontFamily: fonts.bodyBold,
  },
  hint: {
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  hintText: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
  },
});
