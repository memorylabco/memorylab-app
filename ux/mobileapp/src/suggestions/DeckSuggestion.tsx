import { acceptDeckSuggestion, moveNotes } from '@memorylab/storage';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PillButton } from '@/capture/parts';
import { ChevronDownIcon, PlusIcon } from '@/components/icons';
import { useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import type { DeckChoice } from '@/decks/library';
import { PickDeck, type Said } from '@/notes/SelectionActions';
import { useWrite, type Change } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

type Props = { note: { id: string; title: string }; deck: DeckChoice; onSaid(said: Said): void };

/** The deck the AI suggests for a note, which a tap moves it to, and a way to another. */
export function DeckSuggestion({ note, deck, onSaid }: Props) {
  const colors = useColors();
  const large = useLargeText();
  const write = useWrite();
  const [picking, setPicking] = useState(false);

  const move = (change: Change<boolean>, to: string) => {
    setPicking(false);
    try {
      onSaid({
        text: write(change)
          ? `${note.title} moved to ${to}.`
          : `Memory Lab didn’t move ${note.title}, as it or ${to} changed in the meantime.`,
      });
    } catch {
      onSaid({ text: 'Memory Lab couldn’t move that note. Nothing was changed. Try again.', failed: true });
    }
  };

  return (
    <View style={styles.suggestion}>
      <PillButton
        accessibilityLabel={`Move ${note.title} to ${deck.title}`}
        variant="suggestion"
        onPress={() => move((db, userId) => acceptDeckSuggestion(db, userId, note.id, deck.id), deck.title)}
        style={styles.accept}
      >
        <View>
          <PlusIcon color={colors.link} size={14} />
        </View>
        <Text numberOfLines={large ? 2 : 1} style={[styles.deck, { color: colors.link }]}>
          {deck.title}
        </Text>
      </PillButton>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Choose another deck for ${note.title}`}
        onPress={() => setPicking(true)}
        style={[styles.change, { borderColor: colors.link, backgroundColor: colors.accentTint }]}
      >
        <ChevronDownIcon color={colors.link} size={16} />
      </Pressable>
      {picking && (
        <PickDeck
          count={1}
          decksOnly
          onPick={({ id, title }) => move((db, userId) => moveNotes(db, userId, [note.id], id).length > 0, title)}
          onCancel={() => setPicking(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  accept: {
    minHeight: 44,
    flexShrink: 1,
  },
  deck: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  change: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
