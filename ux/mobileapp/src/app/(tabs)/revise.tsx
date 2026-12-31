import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { phoneTabBarHeight } from '@/components/TabBar';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { firstNoteText } from '@/home/home';
import { comingReminders, useDailyReminder, whenReminded } from '@/reminders/dailyReminder';
import { comingUp, dueDecks, hasNotes, minutesFor, notes, revisionSettings, type DueDeck } from '@/revise/revision';
import { useRefreshWhileOpen } from '@/revise/useRefreshWhileOpen';
import { noSessionLimit, sessionSize } from '@memorylab/core';
import type { Database } from '@memorylab/storage';
import { useContent } from '@/storage/useContent';
import { useNewNote } from '@/studyAi/newNote';
import { fonts, useColors, useIsTablet, type Colors } from '@/theme';

export default function ReviseScreen() {
  const { deck } = useLocalSearchParams<{ deck?: string }>();
  const tick = useRefreshWhileOpen();
  const { reminder, allowed, failed } = useDailyReminder();
  const reminding = reminder?.on && allowed && !failed ? reminder : undefined;
  const read = useCallback(
    (db: Database, userId: string) => ({
      tick,
      decks: dueDecks(db, userId),
      settings: revisionSettings(db, userId),
      comingUp: comingUp(db, userId),
      hasNotes: hasNotes(db, userId),
      nextReminder: reminding && comingReminders(db, userId, reminding)[0],
    }),
    [tick, reminding],
  );
  const state = useContent(read);
  return state.decks.length ? (
    <Picker key={deck} decks={state.decks} only={deck} sessionLimit={state.settings.sessionLimit} />
  ) : !state.hasNotes ? (
    <FirstNote />
  ) : (
    <AllCaughtUp {...state.comingUp} reminder={state.nextReminder && whenReminded(state.nextReminder.at)} />
  );
}

function Screen({ children }: { children: ReactNode }) {
  const colors = useColors();
  const isTablet = useIsTablet();
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView
      edges={isTablet ? ['top', 'bottom', 'right'] : ['top']}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          isTablet ? styles.tabletContent : { paddingBottom: phoneTabBarHeight(insets.bottom) + 92 },
        ]}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

function Picker({ decks, only, sessionLimit }: { decks: DueDeck[]; only?: string; sessionLimit: number }) {
  const colors = useColors();
  const router = useRouter();
  const [skipped, setSkipped] = useState<Set<string>>(() =>
    decks.some((d) => d.key === only) ? new Set(decks.filter((d) => d.key !== only).map((d) => d.key)) : new Set(),
  );
  const picked = decks.filter((d) => !skipped.has(d.key));
  const due = decks.reduce((n, d) => n + d.due, 0);
  const available = picked.reduce((n, d) => n + d.due, 0);
  const count = sessionSize(available, sessionLimit);
  const allPicked = picked.length === decks.length;

  const toggle = (key: string) =>
    setSkipped((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <Screen>
      <View style={styles.pickerTop}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setSkipped(allPicked ? new Set(decks.map((d) => d.key)) : new Set())}
          style={styles.toggleAll}
        >
          <Text style={[styles.toggleAllText, { color: colors.link }]}>{allPicked ? 'Clear all' : 'Select all'}</Text>
        </Pressable>
      </View>
      <View style={styles.intro}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          What to revise?
        </Text>
        <Text style={[styles.lead, { color: colors.secondary }]}>
          {`${notes(due)} ${due === 1 ? 'is' : 'are'} due ${decks.length === 1 ? 'in 1 deck' : `across ${decks.length} decks`}. Untick a deck to skip it today; its notes stay due.`}
        </Text>
      </View>
      <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {decks.map((deck, i) => (
          <DeckRow
            key={deck.key}
            deck={deck}
            on={!skipped.has(deck.key)}
            first={i === 0}
            colors={colors}
            onPress={() => toggle(deck.key)}
          />
        ))}
      </View>
      {sessionLimit !== noSessionLimit && (
        <Text style={[styles.small, { color: colors.secondary }]}>
          {`Sessions hold up to ${notes(sessionLimit)}.${count < available ? ' The rest wait for your next session.' : ''}`}
        </Text>
      )}
      {count > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Start · ${notes(count)}, about ${minutesFor(count)} min`}
          onPress={() =>
            router.push({ pathname: '/revision', params: { decks: picked.map((d) => d.key).join(',') } })
          }
          style={[styles.start, { backgroundColor: colors.accent }]}
        >
          <Text style={[styles.startText, { color: colors.onAccent }]}>{`Start · ${notes(count)}`}</Text>
          <Text style={[styles.startDetail, { color: colors.onAccentSecondary }]}>{`About ${minutesFor(count)} min`}</Text>
        </Pressable>
      ) : (
        <View aria-disabled style={[styles.start, { backgroundColor: colors.sunken }]}>
          <Text style={[styles.startText, { color: colors.secondary }]}>Pick at least one deck</Text>
        </View>
      )}
    </Screen>
  );
}

function DeckRow({
  deck,
  on,
  first,
  colors,
  onPress,
}: {
  deck: DueDeck;
  on: boolean;
  first: boolean;
  colors: Colors;
  onPress: () => void;
}) {
  const large = useLargeText();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={deck.title}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={[styles.row, large && stacked, !first && { borderTopWidth: 1, borderTopColor: colors.divider }]}
    >
      <View style={styles.marks}>
        <View
          style={[
            styles.box,
            on ? { backgroundColor: colors.accent } : { borderWidth: 2, borderColor: colors.radio },
          ]}
        >
          {on && (
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={colors.onAccent} strokeWidth={3}>
              <Path d="M5 12l5 5 9-10" strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          )}
        </View>
        <View style={[styles.swatch, { backgroundColor: deck.color ?? colors.border }]} />
      </View>
      <View style={[styles.rowText, !large && styles.grow]}>
        <Text style={[styles.deckTitle, { color: colors.ink }]}>{deck.title}</Text>
        {deck.topic && <Text style={[styles.small, { color: colors.secondary }]}>{deck.topic}</Text>}
      </View>
      <Text style={[styles.dueLabel, { color: colors.ink }]}>{`${deck.due} due`}</Text>
    </Pressable>
  );
}

function FirstNote() {
  const colors = useColors();
  const newNote = useNewNote();
  return (
    <Screen>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
        Revise
      </Text>
      <View style={styles.caughtUp}>
        <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.ink }]}>
          Write your first note
        </Text>
        <Text style={[styles.lead, styles.centred, { color: colors.secondary }]}>{firstNoteText}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={newNote} style={[styles.start, { backgroundColor: colors.accent }]}>
        <Text style={[styles.startText, { color: colors.onAccent }]}>Write a note</Text>
      </Pressable>
    </Screen>
  );
}

function AllCaughtUp({ tomorrow, week, reminder }: { tomorrow: number; week: number; reminder?: string }) {
  const colors = useColors();
  return (
    <Screen>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
        Revise
      </Text>
      <View style={styles.caughtUp}>
        <View style={[styles.caughtUpMark, { backgroundColor: colors.plus }]}>
          <Svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke={colors.onPlus} strokeWidth={2.4}>
            <Path d="M5 12l5 5 9-10" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </View>
        <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.ink }]}>
          All caught up
        </Text>
        <Text style={[styles.lead, styles.centred, { color: colors.secondary }]}>
          {reminder ? `Nothing is due right now. We’ll remind you ${reminder}.` : 'Nothing is due right now.'}
        </Text>
      </View>
      {week > 0 && (
        <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.overline, { color: colors.secondary }]}>Coming up</Text>
          {tomorrow > 0 && <ComingUpRow label="Tomorrow" count={tomorrow} colors={colors} />}
          <ComingUpRow label="Next 7 days" count={week} colors={colors} divided={tomorrow > 0} />
        </View>
      )}
    </Screen>
  );
}

function ComingUpRow({ label, count, colors, divided }: { label: string; count: number; colors: Colors; divided?: boolean }) {
  return (
    <View
      accessibilityLabel={label}
      style={[styles.comingUpRow, divided && { borderTopWidth: 1, borderTopColor: colors.divider }]}
    >
      <Text style={[styles.comingUpText, { color: colors.ink }]}>{label}</Text>
      <Text style={[styles.comingUpCount, { color: colors.ink }]}>{notes(count)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 18,
  },
  tabletContent: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingBottom: 32,
  },
  pickerTop: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  toggleAll: {
    minHeight: 44,
    justifyContent: 'center',
  },
  toggleAllText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  intro: {
    gap: 6,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  subtitle: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 32,
  },
  lead: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  centred: {
    textAlign: 'center',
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
  box: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: {
    width: 10,
    height: 36,
    borderRadius: 5,
  },
  marks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  grow: {
    flex: 1,
  },
  rowText: {
    gap: 2,
  },
  deckTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  small: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  dueLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  start: {
    minHeight: 58,
    paddingVertical: 8,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    marginTop: 8,
    paddingHorizontal: 12,
  },
  startText: {
    textAlign: 'center',
    fontFamily: fonts.bodyBold,
    fontSize: 16,
  },
  startDetail: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  caughtUp: {
    alignItems: 'center',
    gap: 12,
    paddingTop: 28,
    paddingHorizontal: 8,
  },
  caughtUpMark: {
    width: 96,
    height: 96,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overline: {
    paddingTop: 12,
    paddingHorizontal: 16,
    paddingBottom: 4,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  comingUpRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  comingUpText: {
    fontFamily: fonts.body,
    fontSize: 15,
  },
  comingUpCount: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
});
