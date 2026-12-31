import { editedAtOf, type ContentDocument } from '@memorylab/core';
import { allNotes, notesDueToday, tags, type Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PillButton } from '@/capture/parts';
import { placeOf } from '@/components/cardRow';
import { Chip } from '@/components/Chip';
import { goBack } from '@/components/goBack';
import { BackIcon, CheckIcon, ChevronDownIcon, SearchIcon } from '@/components/icons';
import { NoteRow, type NoteRowData } from '@/components/NoteRow';
import { Text } from '@/components/Text';
import { cardKinds, cardsLabel, deckTitle, deckTitles, editedLabel, snippet, textOf, titleOf } from '@/notes/notes';
import { useToday } from '@/revise/useToday';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

type Filter = 'all' | 'ungrouped' | 'due' | 'bare';

type Row = { note: ContentDocument; in: Record<Filter, boolean>; tags: unknown[]; sortTitle: string; createdAt: number; editedAt: number };

// v2's filters, in its order and its words.
const filters: { value: Filter; label: string; empty: string }[] = [
  { value: 'all', label: 'All', empty: 'No notes yet.' },
  { value: 'ungrouped', label: 'Ungrouped', empty: 'Every note is in a deck.' },
  { value: 'due', label: 'Due', empty: 'No notes are due today.' },
  { value: 'bare', label: 'No cards', empty: 'Every note has a card.' },
];

function rows(db: Database, userId: string): { notes: Row[]; now: number } {
  const due = new Set(notesDueToday(db, userId).map((note) => note.id));
  const titles = deckTitles(db, userId);
  return {
    notes: allNotes(db, userId).map((note) => ({
      note,
      in: {
        all: true,
        ungrouped: deckTitle(note, titles) === undefined,
        due: due.has(note.id),
        bare: cardKinds(note).length === 0,
      },
      tags: Array.isArray(note.tags) ? note.tags : [],
      sortTitle: typeof note.title === 'string' ? note.title : '',
      createdAt: note.createdAt || 0,
      editedAt: editedAtOf(note) || 0,
    })),
    now: Date.now(),
  };
}

function rowData({ note, editedAt }: Row, now: number): NoteRowData {
  return {
    id: note.id,
    title: titleOf(note),
    snippet: snippet(textOf(note), ''),
    meta: cardsLabel(note),
    edited: editedLabel(editedAt, now),
  };
}

// The web's six sort options, named for the phone.
const sorts = [
  { label: 'Recently edited', compare: (a: Row, b: Row) => b.editedAt - a.editedAt },
  { label: 'Least recently edited', compare: (a: Row, b: Row) => a.editedAt - b.editedAt },
  { label: 'Newest first', compare: (a: Row, b: Row) => b.createdAt - a.createdAt },
  { label: 'Oldest first', compare: (a: Row, b: Row) => a.createdAt - b.createdAt },
  { label: 'Title A–Z', compare: (a: Row, b: Row) => a.sortTitle.localeCompare(b.sortTitle) },
  { label: 'Title Z–A', compare: (a: Row, b: Row) => b.sortTitle.localeCompare(a.sortTitle) },
];
type Sort = (typeof sorts)[number];

function SortMenu({ current, onPick }: { current: Sort; onPick(sort: Sort): void }) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Sort"
      style={[styles.menu, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      {sorts.map((sort, index) => {
        const checked = sort === current;
        return (
          <Pressable
            key={sort.label}
            accessibilityRole="radio"
            accessibilityLabel={sort.label}
            accessibilityState={{ checked }}
            onPress={() => onPick(sort)}
            style={[styles.menuItem, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
          >
            <Text style={[styles.menuText, { color: colors.ink }, checked && styles.menuChecked]}>{sort.label}</Text>
            {checked && <CheckIcon color={colors.ink} />}
          </Pressable>
        );
      })}
    </View>
  );
}

type Menu = 'sort' | 'tags';

export default function AllNotesScreen() {
  const colors = useColors();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [tag, setTag] = useState<string>();
  const [sort, setSort] = useState(sorts[0]);
  const [open, setOpen] = useState<Menu>();
  const today = useToday();
  const { notes, now } = useContent(useCallback((db: Database, userId: string) => ({ today, ...rows(db, userId) }), [today]));
  const allTags = useContent(tags);
  // A tag renamed or removed since it was picked narrows nothing, nor does another that takes its name later.
  if (tag !== undefined && !allTags.includes(tag)) setTag(undefined);
  const shown = notes
    .filter((note) => note.in[filter] && (tag === undefined || note.tags.includes(tag)))
    .sort(sort.compare);
  const toggle = (menu: Menu) => setOpen((current) => (current === menu ? undefined : menu));

  const empty = tag === undefined ? filters.find(({ value }) => value === filter)!.empty : `No notes here have #${tag}.`;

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
      <FlatList
        testID="all-notes"
        data={shown}
        keyExtractor={(row) => row.note.id}
        renderItem={({ item, index }) => <NoteRow note={rowData(item, now)} place={placeOf(index, shown.length)} snippetLines={1} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
                All notes
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sort: ${sort.label}`}
                accessibilityState={{ expanded: open === 'sort' }}
                onPress={() => toggle('sort')}
                style={styles.sort}
              >
                <Text style={[styles.sortText, { color: colors.body }]}>{sort.label}</Text>
                <ChevronDownIcon color={colors.body} />
              </Pressable>
            </View>
            {open === 'sort' && (
              <SortMenu
                current={sort}
                onPick={(picked) => {
                  setSort(picked);
                  setOpen(undefined);
                }}
              />
            )}
            <View style={styles.chips}>
              {filters.map(({ value, label }) => (
                <Chip
                  key={value}
                  label={`${label} · ${notes.filter((note) => note.in[value]).length}`}
                  selected={value === filter}
                  onPress={() => setFilter(value)}
                />
              ))}
              {tag !== undefined && <Chip label={`#${tag}`} selected onPress={() => setTag(undefined)} />}
              {allTags.length > 0 && <Chip label="Tags" selected={open === 'tags'} onPress={() => toggle('tags')} />}
            </View>
            {open === 'tags' && (
              <View style={styles.chips}>
                <PillButton
                  label="Manage tags"
                  variant="outline"
                  onPress={() => {
                    setOpen(undefined);
                    router.push('/tags');
                  }}
                />
                {allTags
                  .filter((each) => each !== tag)
                  .map((each) => (
                    <Chip
                      key={each}
                      label={`#${each}`}
                      selected={false}
                      onPress={() => {
                        setTag(each);
                        setOpen(undefined);
                      }}
                    />
                  ))}
              </View>
            )}
            {filter === 'ungrouped' && (
              <View style={[styles.hint, { backgroundColor: colors.accentTint }]}>
                <Text style={[styles.hintText, { color: colors.onAccentTint }]}>
                  Ungrouped notes still come up for revision. Move them into a deck to keep things tidy.
                </Text>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={<Text style={[styles.message, { color: colors.secondary }]}>{empty}</Text>}
        contentContainerStyle={styles.content}
      />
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
  },
  header: {
    gap: 14,
    paddingBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  sort: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sortText: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  menu: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    overflow: 'hidden',
  },
  menuItem: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuText: {
    flexShrink: 1,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  menuChecked: {
    fontFamily: fonts.bodySemiBold,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
