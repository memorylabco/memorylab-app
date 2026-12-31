import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ChevronIcon, CloseIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { titleOf } from '@/notes/notes';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { connectionSentence } from '@memorylab/core';
import { getDocument, readingConnections, type Database } from '@memorylab/storage';

import { forgetCapture, useLatestCapture } from './latestCapture';

const shown = 3;

const stop = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** The notes from other sources the phone's latest note connects to, the surest first, once its connections sync. */
export function ConnectsToReading() {
  const colors = useColors();
  const router = useRouter();
  const noteId = useLatestCapture();
  const read = useCallback(
    (db: Database, userId: string) => {
      const note = noteId ? getDocument(db, userId, noteId) : undefined;
      if (!noteId || !note) return null;
      const connections = readingConnections(db, userId, [noteId]).slice(0, shown);
      return connections.length ? { title: titleOf(note), connections } : null;
    },
    [noteId],
  );
  const reading = useContent(read);
  if (!reading) return null;

  return (
    <View
      accessibilityLabel="Connects to what you read"
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={styles.top}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            Connects to what you read
          </Text>
          <Text numberOfLines={1} style={[styles.from, { color: colors.secondary }]}>
            {`From your note “${reading.title}”`}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide what your note connects to"
          onPress={() => void forgetCapture().catch(() => {})}
          hitSlop={4}
          style={styles.hide}
        >
          <CloseIcon color={colors.secondary} size={18} />
        </Pressable>
      </View>
      {reading.connections.map((connection) => {
        const [from, to] =
          connection.fromNoteId === connection.captureNoteId ? [reading.title, connection.title] : [connection.title, reading.title];
        const why = connection.reason ?? connectionSentence(from, connection.relation, to);
        return (
          <Pressable
            key={connection.id}
            accessibilityRole="link"
            accessibilityLabel={[connection.title, why].map(stop).join(' ')}
            onPress={() => router.push({ pathname: '/note/[id]', params: { id: connection.noteId } })}
            style={[styles.row, { borderTopColor: colors.divider }]}
          >
            <View style={styles.rowText}>
              <Text numberOfLines={2} style={[styles.noteTitle, { color: colors.ink }]}>
                {connection.title}
              </Text>
              <Text style={[styles.why, { color: colors.secondary }]}>{why}</Text>
            </View>
            <ChevronIcon color={colors.secondary} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingTop: 14,
    paddingLeft: 16,
    paddingBottom: 10,
  },
  heading: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  from: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  hide: {
    width: 44,
    height: 44,
    marginTop: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
  },
  rowText: {
    flex: 1,
    gap: 3,
  },
  noteTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  why: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});
