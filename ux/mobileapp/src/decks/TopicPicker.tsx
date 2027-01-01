import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { readingColumn } from '@/components/column';
import { DashIcon, FolderIcon, PlusIcon, SearchIcon } from '@/components/icons';
import { barText, stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useContent, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { createTopic, plural, readTopicChoices, ungrouped, type TopicChoice } from './library';
import { Button, Swatch } from './ui';

type Props = {
  current: string | null;
  // Moving an existing deck names the deck and can't confirm the topic it is already in.
  deck?: { title: string; color: string | undefined };
  onPick(topicId: string | null): void;
  onCancel(): void;
};

export function TopicPicker({ current, deck, onPick, onCancel }: Props) {
  const colors = useColors();
  const large = useLargeText();
  const write = useWrite();
  const choices = useContent(readTopicChoices);
  const [picked, setPicked] = useState(current);
  const [query, setQuery] = useState('');

  const text = query.trim();
  const shown = text
    ? choices.filter((choice) => choice.path.toLowerCase().includes(text.toLowerCase()))
    : choices;
  const nameOf = (id: string | null) => (id === null ? undefined : choices.find((choice) => choice.id === id)?.path);
  const pickedName = nameOf(picked);
  const currentName = nameOf(current);

  const confirm = deck
    ? picked === current
      ? { label: `Already in ${currentName ?? ungrouped}`, disabled: true }
      : { label: pickedName ? `Move to ${pickedName}` : 'Move to no topic', disabled: false }
    : { label: pickedName ? `Use ${pickedName}` : 'Use no topic', disabled: false };

  const addTopic = () => {
    const topic = write(createTopic(text));
    setPicked(topic.id);
    setQuery('');
    Keyboard.dismiss();
  };

  const meta = (choice: TopicChoice) =>
    [choice.id === current ? 'Current' : null, choice.depth > 0 ? choice.path : null, plural(choice.decks, 'deck')]
      .filter(Boolean)
      .join(' · ');

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.screen}>
        <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.divider }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} style={styles.headerSide}>
            <Text {...barText} style={[styles.cancel, { color: colors.ink }]}>Cancel</Text>
          </Pressable>
          <Text {...barText} accessibilityRole="header" style={[styles.headerTitle, { color: colors.ink }]}>
            {deck ? 'Move to topic' : 'Topic'}
          </Text>
          <View style={styles.headerSide} />
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {deck && (
            <View style={[styles.deck, large && stacked]}>
              <Swatch color={deck.color} size={40} radius={12} />
              <View style={styles.deckText}>
                <Text style={[styles.deckTitle, { color: colors.ink }]}>{deck.title}</Text>
                <Text style={[styles.meta, { color: colors.secondary }]}>
                  {currentName ? `Now in ${currentName}` : `Now in ${ungrouped}`}
                </Text>
              </View>
            </View>
          )}

          <View style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SearchIcon color={colors.secondary} size={18} />
            <TextField
              accessibilityLabel="Search topics"
              placeholder="Search or create a topic"
              placeholderTextColor={colors.secondary}
              value={query}
              onChangeText={setQuery}
              style={[styles.searchInput, { color: colors.ink }]}
            />
          </View>

          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Topic"
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            {[null, ...shown].map((choice, index) => {
              const id = choice?.id ?? null;
              const checked = picked === id;
              return (
                <Pressable
                  key={id ?? 'none'}
                  accessibilityRole="radio"
                  accessibilityLabel={choice?.title ?? 'No topic'}
                  accessibilityState={{ checked }}
                  onPress={() => {
                    setPicked(id);
                    Keyboard.dismiss();
                  }}
                  style={[
                    styles.row,
                    { backgroundColor: checked ? colors.picked : colors.card },
                    index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                  ]}
                >
                  <View style={{ width: (choice?.depth ?? 0) * 20 }} />
                  {!large &&
                    (choice ? <FolderIcon color={colors.secondary} size={18} /> : <DashIcon color={colors.secondary} size={18} />)}
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: colors.ink }]}>{choice?.title ?? 'No topic'}</Text>
                    <Text style={[styles.meta, { color: colors.secondary }]}>
                      {choice ? meta(choice) : `Shown under ${ungrouped} decks`}
                    </Text>
                  </View>
                  <View style={[styles.radio, { borderColor: checked ? colors.ink : colors.radio }]}>
                    {checked && <View style={[styles.dot, { backgroundColor: colors.ink }]} />}
                  </View>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text ? `New topic “${text}”` : 'New topic'}
              accessibilityHint={text ? undefined : 'Type the new topic’s name in the search box first.'}
              accessibilityState={{ disabled: !text }}
              disabled={!text}
              onPress={addTopic}
              style={[styles.newTopic, { borderTopColor: colors.divider }]}
            >
              <PlusIcon color={text ? colors.link : colors.secondary} size={18} />
              <Text style={[styles.newTopicLabel, { color: text ? colors.link : colors.secondary }]}>
                {text ? `New topic “${text}”` : 'New topic'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.divider }]}>
          <View style={styles.footerColumn}>
            <Button
              label={confirm.label}
              variant="accent"
              disabled={confirm.disabled}
              pinned
              onPress={() => onPick(picked)}
              style={styles.confirm}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  headerSide: {
    minWidth: 60,
    minHeight: 44,
    justifyContent: 'center',
  },
  cancel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  headerTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  body: {
    ...readingColumn,
    padding: 20,
    paddingTop: 16,
    gap: 14,
  },
  deck: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  deckText: {
    flexShrink: 1,
    gap: 1,
  },
  deckTitle: {
    fontFamily: fonts.heading,
    fontSize: 17,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  search: {
    minHeight: 44,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 16,
    padding: 0,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  rowTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  newTopic: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
  },
  newTopicLabel: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  footer: {
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: 1,
  },
  footerColumn: {
    ...readingColumn,
    paddingHorizontal: 20,
  },
  confirm: {
    minHeight: 56,
    borderRadius: 18,
  },
});
