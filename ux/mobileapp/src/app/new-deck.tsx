import { deckSwatches } from '@memorylab/core';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { readingColumn } from '@/components/column';
import { ChevronIcon, FolderIcon } from '@/components/icons';
import { barText, stacked, useLargeText } from '@/components/largeText';
import { largestScale, Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { createDeck, readTopicChoices } from '@/decks/library';
import { TopicPicker } from '@/decks/TopicPicker';
import { ColourPicker, Swatch } from '@/decks/ui';
import { useContent, useWrite } from '@/storage/useContent';
import { fonts, useColors, useHasSplitView } from '@/theme';

export default function NewDeckScreen() {
  const colors = useColors();
  const large = useLargeText();
  const split = useHasSplitView();
  const router = useRouter();
  const write = useWrite();
  const choices = useContent(readTopicChoices);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [topicId, setTopicId] = useState<string | null>(null);
  const [color, setColor] = useState<string>(deckSwatches[0].hex);
  const [picking, setPicking] = useState(false);
  const topic = choices.find((choice) => choice.id === topicId)?.path;
  const name = title.trim();

  const create = () => {
    const deck = write(createDeck({ title: name, description: description.trim(), topicId, color }));
    if (split) router.dismissTo({ pathname: '/decks', params: { deck: deck.id } });
    else router.replace({ pathname: '/deck/[id]', params: { id: deck.id } });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: colors.card }]}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={() => router.back()} style={styles.cancel}>
          <Text {...barText} style={[styles.cancelLabel, { color: colors.ink }]}>Cancel</Text>
        </Pressable>
        <Text {...barText} accessibilityRole="header" style={[styles.headerTitle, { color: colors.ink }]}>
          New deck
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create"
          accessibilityState={{ disabled: !name }}
          disabled={!name}
          onPress={create}
          style={[styles.create, { backgroundColor: name ? colors.accent : colors.sunken }]}
        >
          <Text {...barText} style={[styles.createLabel, { color: name ? colors.onAccent : colors.secondary }]}>Create</Text>
        </Pressable>
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={[styles.nameRow, large && [stacked, styles.stackedName]]}>
          <Swatch color={color} size={72} radius={20} />
          <View style={!large ? styles.field : styles.stackedField}>
            <Text style={[styles.label, { color: colors.onChip }]}>Name</Text>
            <TextField
              accessibilityLabel="Name"
              autoFocus
              value={title}
              onChangeText={setTitle}
              returnKeyType="next"
              style={[styles.nameInput, { color: colors.ink, borderColor: colors.ink }]}
            />
          </View>
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.onChip }]}>
            Description <Text style={[styles.optional, { color: colors.secondary }]}>(optional)</Text>
          </Text>
          <TextInput
            accessibilityLabel="Description (optional)"
            multiline
            maxFontSizeMultiplier={largestScale(styles.description)}
            placeholder="What’s this deck for?"
            placeholderTextColor={colors.secondary}
            value={description}
            onChangeText={setDescription}
            style={[styles.description, large && styles.tallDescription, { color: colors.ink, borderColor: colors.border }]}
          />
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.onChip }]}>Topic</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Topic: ${topic ?? 'No topic'}`}
            onPress={() => setPicking(true)}
            style={[styles.topic, { borderColor: colors.border }]}
          >
            <FolderIcon color={colors.secondary} />
            <Text style={[styles.topicName, { color: topic ? colors.ink : colors.secondary }]}>{topic ?? 'No topic'}</Text>
            <ChevronIcon color={colors.secondary} />
          </Pressable>
          <Text style={[styles.hint, { color: colors.secondary }]}>
            Topics group decks on the Decks screen. You can skip this.
          </Text>
        </View>

        <ColourPicker value={color} onChange={setColor} size={40} />
      </ScrollView>

      <Modal visible={picking} animationType="slide" onRequestClose={() => setPicking(false)}>
        <TopicPicker
          current={topicId}
          onPick={(id) => {
            setTopicId(id);
            setPicking(false);
          }}
          onCancel={() => setPicking(false)}
        />
      </Modal>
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
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  cancel: {
    minHeight: 44,
    justifyContent: 'center',
  },
  cancelLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  headerTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  create: {
    minHeight: 40,
    paddingVertical: 4,
    paddingHorizontal: 18,
    borderRadius: 999,
    justifyContent: 'center',
  },
  createLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  body: {
    ...readingColumn,
    paddingHorizontal: 20,
    paddingVertical: 24,
    gap: 22,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 14,
  },
  stackedName: {
    alignItems: 'stretch',
  },
  field: {
    flex: 1,
    gap: 6,
  },
  stackedField: {
    gap: 6,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  optional: {
    fontFamily: fonts.body,
  },
  nameInput: {
    minHeight: 48,
    borderWidth: 2,
    borderRadius: 14,
    paddingHorizontal: 12,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  description: {
    height: 72,
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 12,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 23,
    textAlignVertical: 'top',
  },
  tallDescription: {
    height: 160,
  },
  topic: {
    minHeight: 52,
    paddingVertical: 4,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topicName: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
});
