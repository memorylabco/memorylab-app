import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import type { WeekDay } from '@memorylab/core';
import type { Database } from '@memorylab/storage';

import { useAiAllowed } from '@/ai/useAi';
import { PillButton } from '@/capture/parts';
import { FlameIcon, LogoMark, SearchIcon } from '@/components/icons';
import { barText, stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { plural } from '@/decks/library';
import { firstNoteText, greeting, longDate, readHome, weekFromMonday, type HardNote, type HomeDeck } from '@/home/home';
import { LatestCaptureCard } from '@/home/LatestCaptureCard';
import { ThisWeek, YourNotes } from '@/home/Progress';
import { useRefreshWhileOpen } from '@/revise/useRefreshWhileOpen';
import { useContent } from '@/storage/useContent';
import { useNewNote } from '@/studyAi/newNote';
import { fonts, useColors, useIsTablet, type Colors } from '@/theme';

export default function HomeScreen() {
  const colors = useColors();
  const isTablet = useIsTablet();
  const router = useRouter();
  const tick = useRefreshWhileOpen();
  const read = useCallback(
    (db: Database, userId: string) => {
      const now = new Date();
      return { tick, now, ...readHome(db, userId, now) };
    },
    [tick],
  );
  const home = useContent(read);
  const { now } = home;
  const welcome = (
    <View style={styles.welcome}>
      <Text style={[styles.date, { color: colors.secondary }]}>{longDate(now)}</Text>
      <Text accessibilityRole="header" style={[styles.greeting, { color: colors.ink }]}>
        {greeting(now)}
      </Text>
    </View>
  );

  return (
    <SafeAreaView
      edges={isTablet ? ['top', 'bottom', 'right'] : ['top']}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <ScrollView
        contentContainerStyle={[styles.content, isTablet && styles.tabletContent]}
      >
        <View style={styles.topBar}>
          {/* The tablet's sidebar says the name already. */}
          {isTablet ? (
            welcome
          ) : (
            <View style={styles.brand}>
              <LogoMark />
              <Text {...barText} accessibilityRole="header" style={[styles.brandName, { color: colors.ink }]}>
                Memory Lab
              </Text>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search notes and decks"
            onPress={() => router.push('/search')}
            style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <SearchIcon color={colors.ink} />
          </Pressable>
        </View>
        {!isTablet && welcome}

        <TodaysRevision
          noNotes={home.notes === 0}
          due={home.due}
          decks={home.dueDecks}
          streak={home.streak}
          week={home.week}
          colors={colors}
          onStart={() => router.navigate('/revise')}
        />
        <LatestCaptureCard />
        <ThisWeek week={home.progress} />
        <View style={styles.section}>
          <View style={styles.sectionTop}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.ink }]}>
              Your decks
            </Text>
            <Pressable accessibilityRole="link" onPress={() => router.navigate('/decks')} style={styles.seeAll}>
              <Text style={[styles.seeAllText, { color: colors.link }]}>See all</Text>
            </Pressable>
          </View>
          {home.decks.length ? (
            <View
              accessibilityLabel="Your decks"
              style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              {home.decks.map((deck, i) => (
                <DeckRow
                  key={deck.id}
                  deck={deck}
                  first={i === 0}
                  colors={colors}
                  onPress={() => router.push({ pathname: '/deck/[id]', params: { id: deck.id } })}
                />
              ))}
            </View>
          ) : (
            <Text style={[styles.empty, { color: colors.secondary }]}>Your decks will show here.</Text>
          )}
          {home.ungrouped > 0 && (
            <Ungrouped
              count={home.ungrouped}
              onPress={() => router.push({ pathname: '/all-notes', params: { filter: 'ungrouped' } })}
            />
          )}
        </View>
        <YourNotes settled={home.settled} count={home.notes} />
        {home.hard.length > 0 && (
          <FoundHard
            hard={home.hard}
            onOpen={(id) => router.push({ pathname: '/note/[id]', params: { id } })}
            onPractise={() => router.push({ pathname: '/revision', params: { notes: home.hard.map((note) => note.id).join(',') } })}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TodaysRevision({
  noNotes,
  due,
  decks,
  streak,
  week,
  colors,
  onStart,
}: {
  noNotes: boolean;
  due: number;
  decks: number;
  streak: number;
  week: WeekDay[];
  colors: Colors;
  onStart: () => void;
}) {
  const newNote = useNewNote();
  const dueLabel = due === 1 ? 'note due' : 'notes due';
  const decksLabel = plural(decks, 'deck');
  const startLabel = noNotes ? 'Write a note' : 'Start revision';
  return (
    <View
      accessibilityLabel={noNotes ? 'Today’s revision' : `Today’s revision, ${due} ${dueLabel}, ${decksLabel}`}
      style={[styles.hero, { backgroundColor: colors.hero, borderColor: colors.heroBorder }]}
    >
      <View style={styles.heroTop}>
        <View style={styles.heroText}>
          <Text style={[styles.overline, { color: colors.onHeroSecondary }]}>Today’s revision</Text>
          {noNotes ? (
            <>
              <Text accessibilityRole="header" style={[styles.firstNoteTitle, { color: colors.onHero }]}>
                Write your first note
              </Text>
              <Text style={[styles.heroDetail, { color: colors.onHeroSecondary }]}>{firstNoteText}</Text>
            </>
          ) : (
            <>
              <View style={styles.countRow}>
                <Text style={[styles.count, { color: colors.onHero }]}>{due}</Text>
                <Text style={[styles.countLabel, { color: colors.onHero }]}>{dueLabel}</Text>
              </View>
              <Text style={[styles.heroDetail, { color: colors.onHeroSecondary }]}>{decksLabel}</Text>
            </>
          )}
        </View>
        {streak > 0 && (
          <View
            accessible
            accessibilityLabel={`${streak}-day streak`}
            style={[styles.streak, { backgroundColor: colors.heroChip }]}
          >
            <FlameIcon color={colors.onHeroChip} />
            <Text style={[styles.streakText, { color: colors.onHeroChip }]}>{plural(streak, 'day')}</Text>
          </View>
        )}
      </View>
      <View accessibilityLabel="This week" style={styles.week}>
        {week.map((day, i) => (
          <WeekDot key={day.date} day={day} name={weekFromMonday[i]} colors={colors} />
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={startLabel}
        onPress={noNotes ? newNote : onStart}
        style={[styles.start, { backgroundColor: colors.accent }]}
      >
        <Text style={[styles.startText, { color: colors.onAccent }]}>{startLabel}</Text>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={colors.onAccent} strokeWidth={2.2}>
          <Path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
    </View>
  );
}

function WeekDot({ day, name, colors }: { day: WeekDay; name: string; colors: Colors }) {
  const label = [name, day.today && 'today', day.reviewed && 'revised'].filter(Boolean).join(', ');
  return (
    <View accessible accessibilityLabel={label} style={styles.weekDay}>
      <View
        testID="day-dot"
        style={[
          styles.dot,
          { backgroundColor: day.reviewed ? colors.accent : day.today ? 'transparent' : colors.heroDot },
          day.today && { borderWidth: 2, borderColor: colors.accent },
        ]}
      />
      <Text {...barText} style={[styles.dayLetter, { color: colors.onHeroSecondary }]}>{name[0]}</Text>
    </View>
  );
}

function Ungrouped({ count, onPress }: { count: number; onPress(): void }) {
  const colors = useColors();
  const large = useLargeText();
  const title = count === 1 ? '1 note isn’t in a deck yet' : `${count} notes aren’t in a deck yet`;
  const detail = useAiAllowed() ? 'Study AI suggests a deck for each one.' : 'Pick a deck for each one.';
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${title}. ${detail}`}
      onPress={onPress}
      style={[styles.list, styles.row, large && stacked, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={[styles.rowText, !large && styles.grow]}>
        <Text style={[styles.deckTitle, { color: colors.ink }]}>{title}</Text>
        <Text style={[styles.meta, { color: colors.secondary }]}>{detail}</Text>
      </View>
      <Text style={[styles.seeAllText, { color: colors.link }]}>Sort them</Text>
    </Pressable>
  );
}

function FoundHard({ hard, onOpen, onPractise }: { hard: HardNote[]; onOpen(id: string): void; onPractise(): void }) {
  const colors = useColors();
  const large = useLargeText();
  return (
    <View accessibilityLabel="Notes you found hard" style={styles.section}>
      <View>
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.ink }]}>
          Notes you found hard
        </Text>
        <Text style={[styles.meta, { color: colors.secondary }]}>Marked Hard or Forgot in your last 3 sessions</Text>
      </View>
      <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {hard.map((note, i) => (
          <Pressable
            key={note.id}
            accessibilityRole="link"
            accessibilityLabel={`${note.title}, ${note.deck}, marked ${note.rating}`}
            onPress={() => onOpen(note.id)}
            style={[styles.row, large && stacked, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
          >
            <View style={[styles.rowText, !large && styles.grow]}>
              <Text numberOfLines={2} style={[styles.deckTitle, { color: colors.ink }]}>
                {note.title}
              </Text>
              <Text numberOfLines={large ? 2 : 1} style={[styles.meta, { color: colors.secondary }]}>
                {note.deck}
              </Text>
            </View>
            <Text style={[styles.rating, { color: colors.onChip, backgroundColor: colors.chip }]}>{note.rating}</Text>
          </Pressable>
        ))}
      </View>
      <PillButton
        label={hard.length === 1 ? 'Practise this note' : `Practise these ${hard.length}`}
        variant="outline"
        onPress={onPractise}
        style={styles.practise}
      />
    </View>
  );
}

function DeckRow({
  deck,
  first,
  colors,
  onPress,
}: {
  deck: HomeDeck;
  first: boolean;
  colors: Colors;
  onPress: () => void;
}) {
  const large = useLargeText();
  const notes = plural(deck.notes, 'note');
  const label = [deck.title, notes, deck.topic, deck.due > 0 ? `${deck.due} due` : undefined].filter(Boolean).join(', ');
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.row, large && stacked, !first && { borderTopWidth: 1, borderTopColor: colors.divider }]}
    >
      <View testID="deck-colour" style={[styles.swatch, { backgroundColor: deck.color ?? colors.border }]} />
      <View style={[styles.rowText, !large && styles.grow]}>
        <Text numberOfLines={large ? 2 : 1} style={[styles.deckTitle, { color: colors.ink }]}>
          {deck.title}
        </Text>
        <Text numberOfLines={large ? 2 : 1} style={[styles.meta, { color: colors.secondary }]}>
          {deck.topic ? `${notes} · ${deck.topic}` : notes}
        </Text>
      </View>
      {deck.due > 0 && (
        <Text style={[styles.due, { backgroundColor: colors.accentTint, color: colors.onAccentTint }]}>
          {`${deck.due} due`}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 22,
  },
  tabletContent: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingBottom: 32,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandName: {
    fontFamily: fonts.display,
    fontSize: 18,
    letterSpacing: -0.2,
  },
  search: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcome: {
    flexShrink: 1,
    gap: 4,
  },
  date: {
    fontFamily: fonts.body,
    fontSize: 14,
  },
  greeting: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  hero: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    gap: 16,
  },
  firstNoteTitle: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  heroTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  heroText: {
    flexShrink: 1,
    gap: 2,
  },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  streakText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  week: {
    flexDirection: 'row',
    gap: 6,
  },
  weekDay: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 28,
    height: 28,
    borderRadius: 9,
  },
  dayLetter: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
  overline: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  countRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: 8,
  },
  count: {
    fontFamily: fonts.display,
    fontSize: 52,
    lineHeight: 60,
    letterSpacing: -1.5,
  },
  countLabel: {
    fontFamily: fonts.body,
    fontSize: 16,
  },
  heroDetail: {
    fontFamily: fonts.body,
    fontSize: 14,
  },
  start: {
    minHeight: 52,
    paddingVertical: 8,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  startText: {
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: fonts.bodyBold,
    fontSize: 16,
  },
  section: {
    gap: 10,
  },
  sectionTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  seeAll: {
    minHeight: 44,
    justifyContent: 'center',
  },
  seeAllText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  list: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 64,
  },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: 10,
  },
  grow: {
    flex: 1,
  },
  rowText: {
    gap: 2,
  },
  rating: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  practise: {
    minHeight: 48,
  },
  deckTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  due: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    overflow: 'hidden',
  },
  empty: {
    fontFamily: fonts.body,
    fontSize: 15,
  },
});
