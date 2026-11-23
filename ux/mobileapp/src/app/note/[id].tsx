import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { goBack } from '@/components/goBack';
import { BackIcon } from '@/components/icons';
import { deckTitle, deckTitles, textOf, titleOf, ungrouped } from '@/notes/notes';
import { getDocument } from '@/storage/content';
import type { Database } from '@/storage/database';
import { useStored } from '@/storage/useStored';
import { fonts, useColors } from '@/theme';

export default function NoteScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const shown = useStored(
    useCallback(
      (db: Database, userId: string) => {
        const note = getDocument(db, userId, id);
        if (note?.contentType !== 'note') return { note: null };
        return {
          note: {
            title: titleOf(note),
            deck: deckTitle(note, deckTitles(db, userId)) ?? ungrouped,
            paragraphs: textOf(note).split('\n').filter(Boolean),
          },
        };
      },
      [id],
    ),
  );

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => goBack(router, '/')} style={styles.navButton}>
          <BackIcon color={colors.ink} />
        </Pressable>
      </View>
      {shown?.note === null && (
        <Text style={[styles.body, styles.content, { color: colors.secondary }]}>This note isn’t on this phone.</Text>
      )}
      {shown?.note && (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[styles.deck, { color: colors.secondary }]}>{shown.note.deck}</Text>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            {shown.note.title}
          </Text>
          {shown.note.paragraphs.map((paragraph, index) => (
            <Text key={index} style={[styles.body, { color: colors.ink }]}>
              {paragraph}
            </Text>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  nav: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  navButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 24,
    gap: 10,
  },
  deck: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.4,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 24,
  },
});
