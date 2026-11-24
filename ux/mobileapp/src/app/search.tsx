import { useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { deckColor } from '@memorylab/core';
import { plural } from '@/decks/library';
import { Swatch } from '@/decks/ui';
import { Chip } from '@/components/Chip';
import { goBack } from '@/components/goBack';
import { SearchIcon } from '@/components/icons';
import { Highlighted, NoteList, type NoteRowData } from '@/components/NoteList';
import { TextField } from '@/components/TextField';
import { deckTitle, deckTitles, snippet, textOf, titleOf, ungrouped } from '@/notes/notes';
import { plainText } from '@/notes/plainText';
import { allNotes, searchCards, searchDecks, searchNotes, type CardMatch } from '@/storage/content';
import type { Database } from '@/storage/database';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

type CardRow = { id: string; note: string; card: CardMatch['card']; kind: string; text: string };
type DeckRow = { id: string; title: string; color: string | undefined; notes: number };
type Results = { notes: NoteRowData[]; cards: CardRow[]; decks: DeckRow[] };

const filters = ['All', 'Notes', 'Cards', 'Decks'] as const;
type Filter = (typeof filters)[number];

const blank = /\{\{[^}]+\}\}/g;

function cardText({ note, card }: CardMatch) {
  if (card === 'cloze') return plainText(String(note.cloze?.text ?? '')).replace(blank, '___');
  return plainText(String(note.flashcard?.front || note.title || ''));
}

function results(db: Database, userId: string, query: string): Results {
  const titles = deckTitles(db, userId);
  const counts = new Map<string, number>();
  for (const note of allNotes(db, userId)) {
    if (typeof note.topicId === 'string') counts.set(note.topicId, (counts.get(note.topicId) ?? 0) + 1);
  }
  return {
    notes: searchNotes(db, userId, query).map((note) => ({
      id: note.id,
      title: titleOf(note),
      snippet: snippet(textOf(note), query),
      meta: deckTitle(note, titles) ?? ungrouped,
    })),
    cards: searchCards(db, userId, query).map((match) => ({
      id: `${match.note.id}:${match.card}`,
      note: match.note.id,
      card: match.card,
      kind: match.card === 'cloze' ? 'Cloze' : 'Flashcard',
      text: cardText(match),
    })),
    decks: searchDecks(db, userId, query).map((deck) => ({
      id: deck.id,
      title: typeof deck.title === 'string' && deck.title ? deck.title : 'Untitled deck',
      color: deckColor(deck),
      notes: counts.get(deck.id) ?? 0,
    })),
  };
}

const none: Results = { notes: [], cards: [], decks: [] };

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.secondary }]}>
        {title} · {count}
      </Text>
      {children}
    </View>
  );
}

function CardList({ cards, query }: { cards: CardRow[]; query: string }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {cards.map((card, index) => (
        <Pressable
          key={card.id}
          accessibilityRole="link"
          accessibilityLabel={`${card.kind}: ${card.text}`}
          onPress={() => router.push({ pathname: '/revision', params: { note: card.note, card: card.card } })}
          style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
        >
          <Text style={[styles.kind, { color: colors.secondary }]}>{card.kind}</Text>
          <Highlighted text={card.text} query={query} lines={2} style={[styles.cardText, { color: colors.ink }]} />
        </Pressable>
      ))}
    </View>
  );
}

function DeckResults({ decks, query }: { decks: DeckRow[]; query: string }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {decks.map((deck, index) => (
        <Pressable
          key={deck.id}
          accessibilityRole="link"
          accessibilityLabel={deck.title}
          onPress={() => router.push({ pathname: '/deck/[id]', params: { id: deck.id } })}
          style={[styles.row, styles.deckRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
        >
          <Swatch color={deck.color} size={32} radius={10} />
          <View style={styles.deckText}>
            <Highlighted text={deck.title} query={query} lines={2} style={[styles.deckTitle, { color: colors.ink }]} />
            <Text style={[styles.kind, { color: colors.secondary }]}>{plural(deck.notes, 'note')}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const nothing: Record<Filter, string> = { All: 'Nothing matches', Notes: 'No notes match', Cards: 'No cards match', Decks: 'No decks match' };

export default function SearchScreen() {
  const colors = useColors();
  const router = useRouter();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const query = text.trim();
  const found = useContent(
    useCallback((db: Database, userId: string) => (query ? results(db, userId, query) : none), [query]),
  );
  const shows = (kind: Filter) => filter === 'All' || filter === kind;
  const notes = shows('Notes') ? found.notes : [];
  const cards = shows('Cards') ? found.cards : [];
  const decks = shows('Decks') ? found.decks : [];

  let body;
  if (!query) {
    body = <Text style={[styles.message, { color: colors.secondary }]}>Search your notes, cards and decks.</Text>;
  } else if (notes.length + cards.length + decks.length === 0) {
    body = <Text style={[styles.message, { color: colors.secondary }]}>{nothing[filter]} “{query}”.</Text>;
  } else {
    body = (
      <>
        {notes.length > 0 && (
          <Section title="Notes" count={notes.length}>
            <NoteList notes={notes} query={query} />
          </Section>
        )}
        {cards.length > 0 && (
          <Section title="Cards" count={cards.length}>
            <CardList cards={cards} query={query} />
          </Section>
        )}
        {decks.length > 0 && (
          <Section title="Decks" count={decks.length}>
            <DeckResults decks={decks} query={query} />
          </Section>
        )}
      </>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.bar}>
        <View style={[styles.field, { backgroundColor: colors.card, borderColor: colors.ink }]}>
          <SearchIcon color={colors.secondary} size={18} />
          <TextField
            accessibilityLabel="Search notes"
            placeholder="Search notes, cards and decks"
            placeholderTextColor={colors.secondary}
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
      <View style={styles.filters}>
        {filters.map((kind) => (
          <Chip key={kind} label={kind} selected={filter === kind} onPress={() => setFilter(kind)} />
        ))}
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
  filters: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 20,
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
  list: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 4,
  },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  deckText: {
    flex: 1,
    gap: 2,
  },
  deckTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  kind: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
  },
  cardText: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
    paddingHorizontal: 4,
  },
});
