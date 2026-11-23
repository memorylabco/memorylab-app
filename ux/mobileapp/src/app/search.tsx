import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { goBack } from '@/components/goBack';
import { SearchIcon } from '@/components/icons';
import { NoteList, type NoteRowData } from '@/components/NoteList';
import { deckTitle, deckTitles, snippet, textOf, titleOf, ungrouped } from '@/notes/notes';
import { searchNotes } from '@/storage/content';
import type { Database } from '@/storage/database';
import { useStored } from '@/storage/useStored';
import { fonts, useColors } from '@/theme';

function results(db: Database, userId: string, query: string): NoteRowData[] {
  const titles = deckTitles(db, userId);
  return searchNotes(db, userId, query).map((note) => ({
    id: note.id,
    title: titleOf(note),
    snippet: snippet(textOf(note), query),
    meta: deckTitle(note, titles) ?? ungrouped,
  }));
}

export default function SearchScreen() {
  const colors = useColors();
  const router = useRouter();
  const [text, setText] = useState('');
  const query = text.trim();
  const found = useStored(
    useCallback((db: Database, userId: string) => ({ query, notes: query ? results(db, userId, query) : [] }), [query]),
  );
  // Until the new query's read lands, the last one's results are stale.
  const notes = found?.query === query ? found.notes : undefined;

  let body;
  if (!query) {
    body = <Text style={[styles.message, { color: colors.secondary }]}>Search your notes by title or content.</Text>;
  } else if (notes?.length === 0) {
    body = <Text style={[styles.message, { color: colors.secondary }]}>No notes match “{query}”.</Text>;
  } else if (notes) {
    body = (
      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.secondary }]}>
          Notes · {notes.length}
        </Text>
        <NoteList notes={notes} query={query} />
      </View>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.bar}>
        <View style={[styles.field, { backgroundColor: colors.card, borderColor: colors.ink }]}>
          <SearchIcon color={colors.secondary} size={18} />
          <TextInput
            accessibilityLabel="Search notes"
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            value={text}
            onChangeText={setText}
            style={[styles.input, { color: colors.ink }]}
          />
        </View>
        <Pressable accessibilityRole="button" onPress={() => goBack(router, '/')} style={styles.cancel}>
          <Text style={[styles.cancelText, { color: colors.ink }]}>Cancel</Text>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
  },
  field: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
  },
  input: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 16,
    padding: 0,
  },
  cancel: {
    minHeight: 44,
    justifyContent: 'center',
  },
  cancelText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    paddingHorizontal: 4,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
    paddingHorizontal: 4,
  },
});
