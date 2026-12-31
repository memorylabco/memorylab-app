import { deckColor, deckColorName } from '@memorylab/core';
import type { Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ChevronIcon, MoreIcon, NoteIcon, PageIcon, PlusIcon } from '@/components/icons';
import { barText, stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { useRefreshWhileOpen } from '@/revise/useRefreshWhileOpen';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { ArchivedNotes } from './ArchivedNotes';
import { DeckOptions } from './DeckOptions';
import { plural, readLibrary, type DeckSection, type DeckSummary } from './library';
import { IconButton, Swatch } from './ui';

const statuses = [
  { label: 'Active', archived: false },
  { label: 'Archived', archived: true },
];

type Props = {
  compact: boolean;
  selected?: string;
  onOpen(deckId: string): void;
};

export function DeckList({ compact, selected, onOpen }: Props) {
  const colors = useColors();
  const large = useLargeText();
  const router = useRouter();
  const tick = useRefreshWhileOpen();
  const library = useContent(useCallback((db: Database, userId: string) => ({ tick, ...readLibrary(db, userId) }), [tick]));
  const [showArchived, setShowArchived] = useState(false);
  const sections = showArchived ? library.archived : library.sections;
  const [options, setOptions] = useState<{ deckId: string; topic?: string }>();
  const optionsFor = options && findSummary(sections, options.deckId);

  return (
    <ScrollView contentContainerStyle={[styles.list, compact && styles.compactList]}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.title, compact && styles.compactTitle, { color: colors.ink }]}>
          Decks
        </Text>
        {compact ? (
          <IconButton
            label="New deck"
            onPress={() => router.push('/new-deck')}
            style={[styles.roundNew, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <PlusIcon color={colors.ink} size={16} />
          </IconButton>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New deck"
            onPress={() => router.push('/new-deck')}
            style={[styles.newDeck, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <PlusIcon color={colors.ink} size={16} />
            <Text {...barText} style={[styles.newDeckLabel, { color: colors.ink }]}>New deck</Text>
          </Pressable>
        )}
      </View>

      <View accessibilityRole="tablist" style={[styles.status, { backgroundColor: colors.chip }]}>
        {statuses.map((tab) => {
          const selected = tab.archived === showArchived;
          return (
            <Pressable
              key={tab.label}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setShowArchived(tab.archived)}
              style={[styles.statusTab, selected && { backgroundColor: colors.card }]}
            >
              <Text
                {...barText}
                style={[
                  styles.statusLabel,
                  selected && styles.statusSelected,
                  { color: selected ? colors.ink : colors.secondary },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {!showArchived && (
        <View style={styles.links}>
          <ListLink
            label="All notes"
            count={library.notes}
            detail={`${plural(library.notes, 'note')} · ${library.ungroupedNotes} ungrouped`}
            Icon={NoteIcon}
            compact={compact}
            onPress={() => router.push('/all-notes')}
          />
          {library.pages > 0 && (
            <ListLink
              label="Pages"
              count={library.pages}
              detail={plural(library.pages, 'page')}
              Icon={PageIcon}
              compact={compact}
              onPress={() => router.push('/pages')}
            />
          )}
        </View>
      )}

      {sections.length === 0 && !showArchived && (
        <Text style={[styles.empty, { color: colors.secondary }]}>Your decks will show here.</Text>
      )}

      {sections.map((section) => (
        <View key={section.topicId ?? ''} accessibilityLabel={`${section.title} decks`} style={styles.section}>
          <View style={[styles.sectionHeader, large && stacked]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.secondary }]}>
              {section.title}
            </Text>
            {!compact && (
              <Text style={[styles.meta, { color: colors.secondary }]}>{plural(section.decks.length, 'deck')}</Text>
            )}
          </View>
          <View style={!compact && [styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {section.decks.map((summary, index) => (
              <DeckRow
                key={summary.deck.id}
                summary={summary}
                compact={compact}
                first={index === 0}
                selected={summary.deck.id === selected}
                onOpen={() => onOpen(summary.deck.id)}
                onOptions={() => setOptions({ deckId: summary.deck.id, topic: section.topicId ? section.title : undefined })}
              />
            ))}
          </View>
        </View>
      ))}

      {showArchived && (
        <ArchivedNotes>
          {sections.length === 0 && (
            <Text style={[styles.empty, { color: colors.secondary }]}>Decks and notes you archive will show here.</Text>
          )}
        </ArchivedNotes>
      )}

      {options && optionsFor && (
        <DeckOptions
          deck={optionsFor.deck}
          topic={options.topic}
          notes={optionsFor.notes}
          onClose={() => setOptions(undefined)}
          onDeleted={() => setOptions(undefined)}
        />
      )}
    </ScrollView>
  );
}

function findSummary(sections: DeckSection[], deckId: string) {
  for (const section of sections) {
    const found = section.decks.find((summary) => summary.deck.id === deckId);
    if (found) return found;
  }
  return undefined;
}

function ListLink({
  label,
  count,
  detail,
  Icon,
  compact,
  onPress,
}: {
  label: string;
  count: number;
  detail: string;
  Icon: typeof NoteIcon;
  compact: boolean;
  onPress(): void;
}) {
  const colors = useColors();
  const large = useLargeText() && !compact;
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={[
        styles.listLink,
        large && stacked,
        compact ? styles.compactListLink : { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
      ]}
    >
      <View style={[styles.listLinkIcon, compact && styles.compactListLinkIcon, { backgroundColor: colors.plus }]}>
        <Icon color={colors.onPlus} size={compact ? 14 : 18} />
      </View>
      <View style={!large && styles.flex}>
        <Text style={[styles.deckTitle, { color: colors.ink }]}>{label}</Text>
        {!compact && <Text style={[styles.meta, { color: colors.secondary }]}>{detail}</Text>}
      </View>
      {compact ? (
        <Text style={[styles.meta, { color: colors.secondary }]}>{count}</Text>
      ) : (
        !large && <ChevronIcon color={colors.secondary} />
      )}
    </Pressable>
  );
}

function DeckRow({
  summary,
  compact,
  first,
  selected,
  onOpen,
  onOptions,
}: {
  summary: DeckSummary;
  compact: boolean;
  first: boolean;
  selected: boolean;
  onOpen(): void;
  onOptions(): void;
}) {
  const colors = useColors();
  const large = useLargeText();
  const { deck, notes, due } = summary;
  const title = String(deck.title ?? '');
  const color = deckColor(deck);
  const label = [title, deckColorName(color)].filter(Boolean).join(', ');
  const archived = deck.isArchived === true;
  const dueLabel = archived ? undefined : due > 0 ? `${due} due` : 'Up to date';
  const pill = [styles.due, { color: colors.onAccentTint, backgroundColor: colors.accentTint }];

  if (compact) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: archived ? plural(notes, 'note') : dueLabel }}
        accessibilityState={{ selected }}
        onPress={onOpen}
        style={[
          styles.compactRow,
          selected && { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
        ]}
      >
        <Swatch color={color} size={28} radius={8} />
        <Text style={[styles.flex, styles.compactDeckTitle, { color: colors.ink }]}>{title}</Text>
        {archived && <Text style={[styles.meta, { color: colors.secondary }]}>{plural(notes, 'note')}</Text>}
        {due > 0 && <Text style={pill}>{due}</Text>}
      </Pressable>
    );
  }

  return (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.divider }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: [plural(notes, 'note'), dueLabel].filter(Boolean).join(', ') }}
        onPress={onOpen}
        style={[styles.rowMain, large && stacked]}
      >
        <Swatch color={color} size={36} radius={10} />
        <View style={!large && styles.flex}>
          <Text style={[styles.deckTitle, { color: colors.ink }]}>{title}</Text>
          <Text style={[styles.meta, { color: colors.secondary }]}>{plural(notes, 'note')}</Text>
        </View>
        {dueLabel && <Text style={due > 0 ? pill : [styles.upToDate, { color: colors.secondary }]}>{dueLabel}</Text>}
      </Pressable>
      <IconButton label={`Options for ${title}`} onPress={onOptions} style={[styles.options, large && styles.corner]}>
        <MoreIcon color={colors.secondary} vertical />
      </IconButton>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  list: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 112,
    gap: 14,
  },
  compactList: {
    paddingTop: 20,
    paddingBottom: 24,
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
  compactTitle: {
    fontSize: 26,
  },
  newDeck: {
    minHeight: 40,
    paddingVertical: 4,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  newDeckLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  roundNew: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
  },
  links: {
    gap: 10,
  },
  listLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 60,
    borderRadius: 18,
  },
  compactListLink: {
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 10,
    borderRadius: 12,
  },
  listLinkIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactListLinkIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
  },
  status: {
    flexDirection: 'row',
    gap: 2,
    padding: 3,
    borderRadius: 14,
  },
  statusTab: {
    flex: 1,
    minHeight: 38,
    paddingVertical: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  statusSelected: {
    fontFamily: fonts.bodyBold,
  },
  empty: {
    fontFamily: fonts.body,
    fontSize: 15,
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
    flexShrink: 1,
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
    gap: 4,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 64,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
  },
  options: {
    marginRight: -8,
  },
  corner: {
    position: 'absolute',
    top: 6,
    right: 14,
  },
  deckTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  compactDeckTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  due: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  upToDate: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    minHeight: 44,
  },
});
