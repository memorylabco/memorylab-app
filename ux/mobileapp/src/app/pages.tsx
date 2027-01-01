import { pageTree, type PageNode } from '@memorylab/core';
import { pageOutlines, type Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { placeOf } from '@/components/cardRow';
import { readingColumn } from '@/components/column';
import { goBack } from '@/components/goBack';
import { BackIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { PageRow } from '@/pages/PageRow';
import { ReadOnly } from '@/pages/ReadOnly';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

type Row = { id: string; title: string; depth: number; parent?: string };

const rowsOf = (pages: PageNode[], depth = 0, parent?: string): Row[] =>
  pages.flatMap(({ id, title, children }) => [{ id, title, depth, parent }, ...rowsOf(children, depth + 1, title)]);

const rows = (db: Database, userId: string) => rowsOf(pageTree(pageOutlines(db, userId)));

export default function PagesScreen() {
  const colors = useColors();
  const router = useRouter();
  const pages = useContent(rows);
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to decks" onPress={() => goBack(router, '/decks')} style={styles.navButton}>
          <BackIcon color={colors.ink} />
        </Pressable>
      </View>
      <FlatList
        testID="pages"
        data={pages}
        keyExtractor={(page) => page.id}
        renderItem={({ item, index }) => <PageRow {...item} place={placeOf(index, pages.length)} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
              Pages
            </Text>
            <ReadOnly>Read your pages here. You can write and edit them in the Memory Lab web app.</ReadOnly>
          </View>
        }
        ListEmptyComponent={<Text style={[styles.message, { color: colors.secondary }]}>No pages yet.</Text>}
        contentContainerStyle={styles.content}
      />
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
    ...readingColumn,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 24,
  },
  header: {
    gap: 14,
    paddingBottom: 14,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
  },
});
