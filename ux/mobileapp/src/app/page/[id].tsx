import { pageTrail, pageTree } from '@memorylab/core';
import { getDocument, notesFromPage, notesWithIds, pageOutlines, type Database } from '@memorylab/storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { placeOf } from '@/components/cardRow';
import { goBack } from '@/components/goBack';
import { BackIcon } from '@/components/icons';
import { NoteRow, type NoteRowData } from '@/components/NoteRow';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { Blocks } from '@/markdown/Markdown';
import { cardsLabel, deckTitle, deckTitles, dayLabel, snippet, textOf, titleOf, ungrouped } from '@/notes/notes';
import { PageRow } from '@/pages/PageRow';
import { ReadOnly } from '@/pages/ReadOnly';
import { readPage } from '@/pages/readPage';
import { QuizMe } from '@/quiz/QuizMe';
import { useContent } from '@/storage/useContent';
import { StudyAiButton } from '@/studyAi/StudyAiButton';
import { fonts, useColors } from '@/theme';

function savedNotes(db: Database, userId: string, pageId: string): NoteRowData[] {
  const titles = deckTitles(db, userId);
  const ids = notesFromPage(db, userId, pageId).map((note) => note.id);
  return notesWithIds(db, userId, ids)
    .map((note) => ({
      id: note.id,
      title: titleOf(note),
      snippet: snippet(textOf(note), ''),
      meta: `${deckTitle(note, titles) ?? ungrouped} · ${cardsLabel(note)}`,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

const editedWhen = (at: number) => `Edited ${dayLabel(at, Date.now())}`;

function pageShown(db: Database, userId: string, id: string) {
  const page = getDocument(db, userId, id);
  if (page?.contentType !== 'page') return undefined;
  const trail = pageTrail(pageTree(pageOutlines(db, userId)), id);
  return {
    title: typeof page.title === 'string' && page.title.trim() ? page.title : 'Untitled page',
    archived: page.isArchived === true,
    edited: typeof page.updatedAt === 'number' ? editedWhen(page.updatedAt) : undefined,
    parent: trail.at(-2),
    blocks: readPage(page.content),
    subPages: trail.at(-1)?.children ?? [],
    notes: savedNotes(db, userId, id),
  };
}

/** A page to read. Pages are written in the web app. */
export default function PageScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const page = useContent(useCallback((db: Database, userId: string) => pageShown(db, userId, id), [id]));
  const meta = page && [page.archived && 'Archived', page.edited].filter(Boolean).join(' · ');

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => goBack(router, '/pages')} style={styles.navButton}>
          <BackIcon color={colors.ink} />
        </Pressable>
      </View>
      {!page ? (
        <Text style={[styles.message, styles.missing, { color: colors.secondary }]}>This page isn’t on this {deviceName()}.</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.heading}>
            {page.parent && (
              <Pressable
                accessibilityRole="link"
                hitSlop={12}
                onPress={() => router.push({ pathname: '/page/[id]', params: { id: page.parent!.id } })}
                style={styles.parent}
              >
                <Text style={[styles.parentText, { color: colors.link }]}>{`In ${page.parent.title}`}</Text>
              </Pressable>
            )}
            <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
              {page.title}
            </Text>
            {meta !== '' && <Text style={[styles.meta, { color: colors.secondary }]}>{meta}</Text>}
          </View>
          <ReadOnly>You can edit this page in the web app.</ReadOnly>
          <QuizMe scope={{ kind: 'page', pageId: id }} />
          <StudyAiButton over={{ page: id }} />
          {page.blocks.length ? (
            <Blocks blocks={page.blocks} style={[styles.text, { color: colors.ink }]} />
          ) : (
            <Text style={[styles.message, { color: colors.secondary }]}>This page is empty.</Text>
          )}
          {page.subPages.length > 0 && (
            <Section title="Sub-pages" count={page.subPages.length}>
              {page.subPages.map(({ id: subId, title }, at) => (
                <PageRow key={subId} id={subId} title={title} place={placeOf(at, page.subPages.length)} />
              ))}
            </Section>
          )}
          {page.notes.length > 0 && (
            <Section title="Notes from this page" count={page.notes.length}>
              {page.notes.map((note, at) => (
                <NoteRow key={note.id} note={note} place={placeOf(at, page.notes.length)} snippetLines={1} />
              ))}
            </Section>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const colors = useColors();
  return (
    <View accessibilityLabel={title} style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.secondary }]}>
        {`${title} · ${count}`}
      </Text>
      <View>{children}</View>
    </View>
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
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    gap: 18,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 40,
  },
  heading: {
    gap: 6,
  },
  parent: {
    alignSelf: 'flex-start',
  },
  parentText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 25,
  },
  section: {
    gap: 8,
    paddingTop: 6,
  },
  sectionTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  missing: {
    paddingHorizontal: 20,
    paddingTop: 6,
  },
});
