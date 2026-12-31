import { deckColor, type ContentDocument } from '@memorylab/core';
import type { Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { cardRow, placeOf, type Place } from '@/components/cardRow';
import { BackIcon, MoreIcon, PlusIcon, ReviseIcon } from '@/components/icons';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { textOf, titleOf } from '@/notes/notes';
import { useRefreshWhileOpen } from '@/revise/useRefreshWhileOpen';
import { useContent } from '@/storage/useContent';
import { StudyAiButton } from '@/studyAi/StudyAiButton';
import { fonts, useColors } from '@/theme';
import { DeckOptions } from './DeckOptions';
import { readDeck } from './library';
import { Button, IconButton, Swatch } from './ui';

type Props = {
  deckId: string;
  wide: boolean;
  onBack?(): void;
  onDeleted(): void;
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

function when(note: ContentDocument, now: Date) {
  const next = note.reviewData?.nextReviewDate;
  if (typeof next !== 'string') return undefined;
  const days = Math.round((startOfDay(new Date(next)).getTime() - startOfDay(now).getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 0) return { label: 'Due today', due: true };
  return { label: days === 1 ? 'Tomorrow' : `In ${days} days`, due: false };
}

const snippet = (note: ContentDocument) => textOf(note).split('\n')[0];

const kinds = (note: ContentDocument) => [note.flashcard && 'Flashcard', note.cloze && 'Cloze'].filter(Boolean) as string[];

type NoteProps = { note: ContentDocument; place: Place; archived: boolean; wide: boolean; now: Date };

function DeckNote({ note, place, archived, wide, now }: NoteProps) {
  const colors = useColors();
  const router = useRouter();
  const large = useLargeText();
  const next = archived ? undefined : when(note, now);
  const noteKinds = kinds(note);
  const whenText = next && (
    <Text
      style={
        next.due
          ? [styles.due, { color: colors.onAccentTint, backgroundColor: colors.accentTint }]
          : [styles.later, { color: colors.secondary }]
      }
    >
      {next.label}
    </Text>
  );
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={titleOf(note)}
      onPress={() => router.push({ pathname: '/note/[id]', params: { id: note.id } })}
      style={[styles.note, wide && styles.wideNote, cardRow(place, colors, { width: 1, separator: colors.divider })]}
    >
      <View style={[styles.noteMain, wide && styles.flex]}>
        <View style={[styles.noteTitleRow, large && stacked]}>
          <Text style={[styles.noteTitle, { color: colors.ink }]}>{titleOf(note)}</Text>
          {!wide && whenText}
        </View>
        <Text numberOfLines={1} style={[styles.meta, { color: colors.secondary }]}>
          {snippet(note)}
        </Text>
        {!wide && noteKinds.length > 0 && (
          <View style={styles.kinds}>
            {noteKinds.map((kind) => (
              <Text key={kind} style={[styles.kind, { color: colors.onChip, backgroundColor: colors.chip }]}>
                {kind}
              </Text>
            ))}
          </View>
        )}
      </View>
      {wide && (
        <>
          <Text style={[styles.wideKinds, { color: colors.onChip }]}>
            {noteKinds.length ? noteKinds.join(' · ') : 'No cards'}
          </Text>
          <View style={styles.wideWhen}>{whenText}</View>
        </>
      )}
    </Pressable>
  );
}

export function DeckDetail({ deckId, wide, onBack, onDeleted }: Props) {
  const colors = useColors();
  const router = useRouter();
  const large = useLargeText() && !wide;
  const tick = useRefreshWhileOpen();
  const read = useCallback(
    (db: Database, userId: string) => {
      const now = new Date();
      return { tick, now, detail: readDeck(db, userId, deckId, now) };
    },
    [tick, deckId],
  );
  const { now, detail } = useContent(read);
  const [options, setOptions] = useState(false);

  if (!detail) {
    return (
      <View style={styles.missing}>
        {onBack && (
          <IconButton label="Back to decks" onPress={onBack} style={styles.back}>
            <BackIcon color={colors.ink} />
          </IconButton>
        )}
        <Text style={[styles.meta, { color: colors.secondary }]}>This deck isn’t on this phone.</Text>
      </View>
    );
  }

  const { deck, topic, archived, notes, due, cards } = detail;
  const overline = [topic, archived && 'Archived'].filter(Boolean).join(' · ');
  const title = String(deck.title ?? '');
  const color = deckColor(deck);
  const reviseLabel = due > 0 ? `Revise ${due} due` : 'Revise';
  const addNote = () => router.push({ pathname: '/capture', params: { deck: deckId } });
  const optionsButton = (
    <IconButton
      label="Deck options"
      onPress={() => setOptions(true)}
      style={wide && [styles.outlined, { borderColor: colors.border, backgroundColor: colors.card }]}
    >
      <MoreIcon color={colors.ink} />
    </IconButton>
  );
  const stats = [
    { label: 'Notes', value: notes.length },
    { label: 'Due today', value: due },
    { label: wide ? 'Cards' : 'Exercises', value: cards },
  ];

  return (
    <>
      <FlatList
        testID="deck-notes"
        data={notes}
        keyExtractor={(note) => note.id}
        renderItem={({ item, index }) => (
          <DeckNote note={item} place={placeOf(index, notes.length)} archived={archived} wide={wide} now={now} />
        )}
        ListHeaderComponent={
          <View style={[styles.header, wide && styles.wideHeader]}>
            {!wide && (
              <View style={styles.topBar}>
                {onBack ? (
                  <IconButton label="Back to decks" onPress={onBack}>
                    <BackIcon color={colors.ink} />
                  </IconButton>
                ) : (
                  <View />
                )}
                {optionsButton}
              </View>
            )}

            <View style={[styles.heading, large && stacked]}>
              {wide && onBack && (
                <IconButton label="Back to decks" onPress={onBack} style={styles.back}>
                  <BackIcon color={colors.ink} />
                </IconButton>
              )}
              <Swatch color={color} size={wide ? 56 : 52} radius={wide ? 16 : 14} />
              <View style={!large && styles.flex}>
                {overline && <Text style={[styles.topic, { color: colors.secondary }]}>{overline}</Text>}
                <Text accessibilityRole="header" style={[styles.title, wide && styles.wideTitle, { color: colors.ink }]}>
                  {title}
                </Text>
              </View>
              {wide && (
                <>
                  {optionsButton}
                  <Button
                    label="Note"
                    variant="outline"
                    icon={<PlusIcon color={colors.ink} size={16} />}
                    onPress={addNote}
                    style={styles.wideButton}
                  />
                  {!archived && (
                    <Button label={reviseLabel} variant="accent" onPress={() => router.push({ pathname: '/revise', params: { deck: deckId } })} style={styles.wideButton} />
                  )}
                </>
              )}
            </View>

            <View
              style={[
                styles.stats,
                wide ? styles.wideStats : [styles.statsCard, { backgroundColor: colors.card, borderColor: colors.border }],
                large && styles.stackedStats,
              ]}
            >
              {stats.map((stat, index) => (
                <View
                  key={stat.label}
                  accessibilityLabel={stat.label}
                  style={[
                    large ? styles.stackedStat : styles.stat,
                    wide
                      ? [styles.wideStat, { backgroundColor: colors.card, borderColor: colors.border }]
                      : index > 0 && !large && { borderLeftWidth: 1, borderLeftColor: colors.divider },
                  ]}
                >
                  <Text style={[styles.statValue, { color: colors.ink }]}>{stat.value}</Text>
                  <Text style={[styles.statLabel, { color: colors.secondary }]}>{stat.label}</Text>
                </View>
              ))}
            </View>

            {!wide && (
              <View style={[styles.actions, large && styles.stackedActions]}>
                {!archived && (
                  <Button
                    label={reviseLabel}
                    variant="accent"
                    icon={<ReviseIcon color={colors.onAccent} size={18} />}
                    onPress={() => router.push({ pathname: '/revise', params: { deck: deckId } })}
                    style={!large && styles.flex}
                  />
                )}
                <Button
                  label="Note"
                  variant="outline"
                  icon={<PlusIcon color={colors.ink} size={16} />}
                  onPress={addNote}
                  style={archived && !large && styles.flex}
                />
              </View>
            )}
            <StudyAiButton over={{ deck: deckId }} />
          </View>
        }
        ListEmptyComponent={<Text style={[styles.meta, { color: colors.secondary }]}>No notes in this deck yet.</Text>}
        contentContainerStyle={[styles.screen, wide && styles.wideScreen]}
      />

      {options && (
        <DeckOptions
          deck={deck}
          topic={topic}
          notes={notes.length}
          onClose={() => setOptions(false)}
          onDeleted={() => {
            setOptions(false);
            onDeleted();
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  screen: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
  },
  wideScreen: {
    paddingHorizontal: 36,
    paddingTop: 36,
  },
  header: {
    gap: 16,
    paddingBottom: 16,
  },
  wideHeader: {
    gap: 18,
    paddingBottom: 18,
  },
  missing: {
    padding: 20,
    gap: 12,
  },
  back: {
    marginLeft: -8,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: -8,
  },
  outlined: {
    borderWidth: 1,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  topic: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  wideTitle: {
    fontSize: 30,
    lineHeight: 36,
  },
  wideButton: {
    minHeight: 44,
    borderRadius: 14,
  },
  stats: {
    flexDirection: 'row',
  },
  statsCard: {
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: 12,
  },
  wideStats: {
    gap: 12,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  stackedStats: {
    flexDirection: 'column',
    gap: 4,
    paddingHorizontal: 16,
  },
  stackedStat: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
  },
  wideStat: {
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  statValue: {
    fontFamily: fonts.display,
    fontSize: 20,
  },
  statLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  stackedActions: {
    flexDirection: 'column',
  },
  note: {
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  wideNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 18,
  },
  noteMain: {
    gap: 6,
  },
  noteTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 8,
  },
  noteTitle: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  due: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  later: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  kinds: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  kind: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  wideKinds: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
  },
  wideWhen: {
    width: 76,
    alignItems: 'center',
  },
});
