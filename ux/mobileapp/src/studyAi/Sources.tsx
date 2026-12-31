import type { Message, ReadSource } from '@memorylab/agent';
import { FIRST_SOURCES, readNotice } from '@memorylab/agent/sources';
import { deckColor } from '@memorylab/core';
import { getDocument, type Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

type Props = {
  answer: Extract<Message, { role: 'assistant' }>;
  /** Called as a note opens over the conversation. */
  beforeOpen(): void;
};

/** A source as it is now, with `opens` false once it is deleted, and for a page, which has no screen here. */
function sourceNow(db: Database, userId: string, { id, title, page }: ReadSource) {
  const doc = getDocument(db, userId, id);
  const there = doc?.contentType === (page ? 'page' : 'note');
  const deck = there && !page && typeof doc?.topicId === 'string' ? getDocument(db, userId, doc.topicId) : undefined;
  return {
    id,
    title: String((there ? doc?.title : title) ?? '').trim() || 'Untitled',
    opens: there && !page,
    color: deck?.contentType === 'deck' ? deckColor(deck) : undefined,
  };
}

/** The notes and pages the answer was given to read, each of which opens its note, or that it read none. */
export function Sources({ answer, beforeOpen }: Props) {
  const colors = useColors();
  const router = useRouter();
  const [all, setAll] = useState(false);
  const { read } = answer;
  const sources = useContent(useCallback((db, userId) => (read ?? []).map((source) => sourceNow(db, userId, source)), [read]));
  const shown = all ? sources : sources.slice(0, FIRST_SOURCES);
  const chip = [styles.chip, { backgroundColor: colors.chip }];
  const label = [styles.label, { color: colors.onChip }];

  return (
    <View style={styles.sources}>
      <Text style={[styles.notice, { color: colors.secondary }]}>{readNotice(answer)}</Text>
      {sources.length > 0 && (
        <View style={styles.chips}>
          {shown.map(({ id, title, opens, color }) =>
            opens ? (
              <Pressable
                key={id}
                accessibilityRole="link"
                accessibilityLabel={title}
                onPress={() => {
                  beforeOpen();
                  router.push({ pathname: '/note/[id]', params: { id } });
                }}
                style={chip}
              >
                <View style={[styles.swatch, { backgroundColor: color ?? colors.border }]} />
                <Text style={label}>{title}</Text>
              </Pressable>
            ) : (
              <View key={id} style={chip}>
                <Text style={[styles.label, { color: colors.secondary }]}>{title}</Text>
              </View>
            ),
          )}
          {shown.length < sources.length && (
            <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={chip}>
              <Text style={label}>{sources.length - shown.length} more</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sources: {
    gap: 8,
  },
  notice: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    maxWidth: '100%',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 22,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    lineHeight: 18,
  },
});
