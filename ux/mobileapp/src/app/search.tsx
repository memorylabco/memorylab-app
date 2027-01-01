import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { deckColor, fillBlanks, plainText, tagsFound, type ContentDocument } from '@memorylab/core';
import { findAll, noteCounts, noteTextFound, type CardMatch, type Database, type FoundPage } from '@memorylab/storage';
import { useConnectivity } from '@/capture/useConnectivity';
import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { plural } from '@/decks/library';
import { Swatch } from '@/decks/ui';
import { cardRow, placeOf, type Place } from '@/components/cardRow';
import { Chip } from '@/components/Chip';
import { readingColumn } from '@/components/column';
import { goBack } from '@/components/goBack';
import { SearchIcon, StudyAiIcon } from '@/components/icons';
import { Highlighted, NoteRow } from '@/components/NoteRow';
import { TextField } from '@/components/TextField';
import { deckTitle, deckTitles, snippet, titleOf, ungrouped } from '@/notes/notes';
import { useContent } from '@/storage/useContent';
import { studyAiAsking } from '@/studyAi/askedInApp';
import { fonts, useColors } from '@/theme';

type NoteItem = { kind: 'note'; id: string; note: ContentDocument; meta: string; archived: boolean };
type CardItem = { kind: 'card'; id: string; match: CardMatch };
type DeckItem = { kind: 'deck'; id: string; title: string; color: string | undefined; notes: number; archived: boolean };
type PageItem = { kind: 'page'; id: string; page: FoundPage };
type Item = NoteItem | CardItem | DeckItem | PageItem;
type Results = { notes: NoteItem[]; cards: CardItem[]; decks: DeckItem[]; pages: PageItem[] };

const filters = ['All', 'Notes', 'Cards', 'Decks', 'Pages'] as const;
type Filter = (typeof filters)[number];

const archivedMark = 'Archived';

// Markdown reads this as text, and not as a rule or formatting, as it can the line it becomes.
const BLANK = '\uE000';

function cardText({ note, card }: CardMatch) {
  if (card === 'cloze') return plainText(fillBlanks(String(note.cloze?.text ?? ''), () => BLANK)).replaceAll(BLANK, '___');
  return plainText(String(note.flashcard?.front || note.title || ''));
}

function results(db: Database, userId: string, query: string): Results {
  const titles = deckTitles(db, userId);
  const found = findAll(db, userId, query);
  const counts = noteCounts(db, userId, found.decks.map(({ document }) => document.id));
  return {
    notes: found.notes.map(({ document: note, archived }) => ({
      kind: 'note',
      id: note.id,
      note,
      archived,
      meta: [
        deckTitle(note, titles) ?? ungrouped,
        ...(archived ? [archivedMark] : []),
        ...tagsFound(note.tags, [note.title, note.content, note.flashcard?.front, note.flashcard?.back, note.cloze?.text], query),
      ].join(' · '),
    })),
    cards: found.cards.map((match) => ({
      kind: 'card',
      id: `${match.note.id}:${match.card}`,
      match,
    })),
    decks: found.decks.map(({ document: deck, archived }) => ({
      kind: 'deck',
      id: deck.id,
      title: typeof deck.title === 'string' && deck.title ? deck.title : 'Untitled deck',
      color: deckColor(deck),
      notes: counts.get(deck.id) ?? 0,
      archived,
    })),
    pages: found.pages.map((page) => ({ kind: 'page', id: page.id, page })),
  };
}

const none: Results = { notes: [], cards: [], decks: [], pages: [] };

const labelOf = (title: string, archived: boolean) => (archived ? `${title}, archived` : title);

function CardResult({ match, place, query }: { match: CardMatch; place: Place; query: string }) {
  const colors = useColors();
  const router = useRouter();
  const kind = match.card === 'cloze' ? 'Cloze' : 'Flashcard';
  const text = cardText(match);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${kind}: ${text}`}
      onPress={() => router.push({ pathname: '/revision', params: { note: match.note.id, card: match.card } })}
      style={[styles.row, cardRow(place, colors)]}
    >
      <Text style={[styles.kind, { color: colors.secondary }]}>{kind}</Text>
      <Highlighted text={text} query={query} lines={2} style={[styles.cardText, { color: colors.ink }]} />
    </Pressable>
  );
}

function DeckResult({ deck, place, query }: { deck: DeckItem; place: Place; query: string }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={labelOf(deck.title, deck.archived)}
      onPress={() => router.push({ pathname: '/deck/[id]', params: { id: deck.id } })}
      style={[styles.row, styles.deckRow, cardRow(place, colors)]}
    >
      <Swatch color={deck.color} size={32} radius={10} />
      <View style={styles.deckText}>
        <Highlighted text={deck.title} query={query} lines={2} style={[styles.deckTitle, { color: colors.ink }]} />
        <Text style={[styles.kind, { color: colors.secondary }]}>{[plural(deck.notes, 'note'), deck.archived && archivedMark].filter(Boolean).join(' · ')}</Text>
      </View>
    </Pressable>
  );
}

function PageResult({ page, place, query }: { page: FoundPage; place: Place; query: string }) {
  const colors = useColors();
  const router = useRouter();
  const text = snippet(page.text, query);
  const meta = [page.path && `In ${page.path}`, page.archived && archivedMark].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={labelOf(page.title, page.archived)}
      onPress={() => router.push({ pathname: '/page/[id]', params: { id: page.id } })}
      style={[styles.row, cardRow(place, colors)]}
    >
      <Highlighted text={page.title} query={query} lines={2} style={[styles.deckTitle, { color: colors.ink }]} />
      {text !== '' && <Highlighted text={text} query={query} lines={2} style={[styles.pageText, { color: colors.secondary }]} />}
      {meta !== '' && <Text style={[styles.kind, { color: colors.secondary }]}>{meta}</Text>}
    </Pressable>
  );
}

function AskStudyAi({ question }: { question: string }) {
  const colors = useColors();
  const router = useRouter();
  const offline = useConnectivity() === 'offline';
  const label = `Ask Study AI about “${question}”`;
  const needs = 'Study AI needs a connection';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={offline ? `${label}. ${needs}` : label}
      accessibilityState={{ disabled: offline }}
      disabled={offline}
      onPress={() => {
        Keyboard.dismiss();
        router.push(studyAiAsking(question));
      }}
      style={[styles.row, styles.deckRow, styles.ask, cardRow(placeOf(0, 1), colors)]}
    >
      <StudyAiIcon color={offline ? colors.secondary : colors.ink} />
      <View style={styles.deckText}>
        <Text numberOfLines={3} style={[styles.deckTitle, { color: offline ? colors.secondary : colors.ink }]}>
          {label}
        </Text>
        {offline && <Text style={[styles.kind, { color: colors.secondary }]}>{needs}</Text>}
      </View>
    </Pressable>
  );
}

const nothing: Record<Filter, string> = {
  All: 'Nothing matches',
  Notes: 'No notes match',
  Cards: 'No cards match',
  Decks: 'No decks match',
  Pages: 'No pages match',
};

const typingPause = 200;

export default function SearchScreen() {
  const colors = useColors();
  const router = useRouter();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(typing.current), []);
  const changeText = (next: string) => {
    setText(next);
    clearTimeout(typing.current);
    const typed = next.trim();
    if (typed) typing.current = setTimeout(() => setQuery(typed), typingPause);
    else setQuery('');
  };
  const found = useContent(
    useCallback((db: Database, userId: string) => (query ? results(db, userId, query) : none), [query]),
  );
  const shows = (kind: Filter) => filter === 'All' || filter === kind;
  const groups: { key: Filter; data: Item[] }[] = [
    { key: 'Notes', data: found.notes },
    { key: 'Cards', data: found.cards },
    { key: 'Decks', data: found.decks },
    { key: 'Pages', data: found.pages },
  ];
  const sections = groups.filter((section) => shows(section.key) && section.data.length > 0);
  const firstSection = sections[0]?.key;
  const empty = query ? `${nothing[filter]} “${query}”.` : 'Search your notes, cards, decks and pages.';

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.bar}>
        <View style={[styles.field, { backgroundColor: colors.card, borderColor: colors.ink }]}>
          <SearchIcon color={colors.secondary} size={18} />
          <TextField
            accessibilityLabel="Search notes"
            placeholder="Search"
            placeholderTextColor={colors.secondary}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            value={text}
            onChangeText={changeText}
            style={[styles.input, { color: colors.ink }]}
          />
        </View>
        <Pressable accessibilityRole="button" onPress={() => goBack(router, '/')} style={styles.cancel}>
          <Text {...barText} style={[styles.cancelText, { color: colors.ink }]}>Cancel</Text>
        </Pressable>
      </View>
      <View style={styles.filters}>
        {filters.map((kind) => (
          <Chip key={kind} label={kind} selected={filter === kind} onPress={() => setFilter(kind)} />
        ))}
      </View>
      <SectionList
        testID="search-results"
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        renderSectionHeader={({ section }) => (
          <Text
            accessibilityRole="header"
            style={[styles.sectionTitle, section.key !== firstSection && styles.laterSection, { color: colors.secondary }]}
          >
            {section.key} · {section.data.length}
          </Text>
        )}
        renderItem={({ item, index, section }) => {
          const place = placeOf(index, section.data.length);
          if (item.kind === 'card') return <CardResult match={item.match} place={place} query={query} />;
          if (item.kind === 'deck') return <DeckResult deck={item} place={place} query={query} />;
          if (item.kind === 'page') return <PageResult page={item.page} place={place} query={query} />;
          const title = titleOf(item.note);
          const note = {
            id: item.id,
            title,
            label: labelOf(title, item.archived),
            snippet: snippet(noteTextFound(item.note, query), query),
            meta: item.meta,
          };
          return <NoteRow note={note} place={place} query={query} />;
        }}
        ListEmptyComponent={<Text style={[styles.message, { color: colors.secondary }]}>{empty}</Text>}
        ListFooterComponent={text.trim() ? <AskStudyAi question={text.trim()} /> : undefined}
        contentContainerStyle={styles.content}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  bar: {
    ...readingColumn,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
  },
  field: {
    flex: 1,
    minHeight: 48,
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
    ...readingColumn,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  content: {
    ...readingColumn,
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  sectionTitle: {
    paddingHorizontal: 4,
    paddingBottom: 8,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  laterSection: {
    paddingTop: 20,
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
  ask: {
    marginTop: 20,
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
  pageText: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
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
