import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  connectionCandidates,
  findRelatedNotes,
  listedConnections,
  notesWithIds,
  saveConnection,
  searchNotes,
  type ConnectionCandidate,
  type Database,
} from '@memorylab/storage';
import { AiOff } from '@/ai/AiOff';
import { useAiConnectivity, useAiFetch } from '@/ai/useAi';
import { readingColumn } from '@/components/column';
import { goBack } from '@/components/goBack';
import { CloseIcon, SearchIcon } from '@/components/icons';
import { barText, stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { deviceName } from '@/deviceName';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

const none: ConnectionCandidate[] = [];

const isLiveNote = (db: Database, userId: string, id: string) => notesWithIds(db, userId, [id]).length > 0;

/** Picks a note to connect the note to, from those related by meaning while online, or by searching. */
export default function ConnectScreen() {
  const colors = useColors();
  const router = useRouter();
  const aiFetch = useAiFetch();
  const userId = useUserId();
  const write = useWrite();
  const { id } = useLocalSearchParams<{ id: string }>();
  const online = useAiConnectivity();
  const [text, setText] = useState('');
  const query = text.trim();
  const [relatedIds, setRelatedIds] = useState<string[]>([]);

  const there = useContent(useCallback((db: Database, user: string) => isLiveNote(db, user, id), [id]));

  useEffect(() => {
    if (online !== 'online' || !there) return;
    let current = true;
    setRelatedIds([]);
    const asking = new AbortController();
    const exclude = listedConnections(appDatabase(), userId, id).map((connection) => connection.noteId);
    findRelatedNotes(aiFetch, { noteId: id, exclude }, asking.signal).then(
      (notes) => {
        if (current) setRelatedIds(notes.map((note) => note.id));
      },
      // Related notes are a help: without them the search still finds every note.
      () => {},
    );
    return () => {
      current = false;
      asking.abort();
    };
    // Asked once each time the phone comes online, not again when the sign-in refreshes.
  }, [online, id, userId, there]);

  const related = useContent(
    useCallback((db: Database, user: string) => connectionCandidates(db, user, id, relatedIds), [id, relatedIds]),
  );
  const matches = useContent(
    useCallback(
      (db: Database, user: string) =>
        query ? connectionCandidates(db, user, id, searchNotes(db, user, query).map((note) => note.id)) : none,
      [id, query],
    ),
  );

  const close = () => goBack(router, { pathname: '/note/[id]', params: { id } });
  const pick = (other: string) => {
    write((db, user) => {
      // A sync can delete either note, or connect them, between showing the picker and the pick.
      if (isLiveNote(db, user, id) && connectionCandidates(db, user, id, [other]).length > 0) {
        saveConnection(db, user, { fromNoteId: id, toNoteId: other });
      }
    });
    close();
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={close}
          style={[styles.close, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <CloseIcon color={colors.ink} />
        </Pressable>
        <Text {...barText} accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
          Connect a note
        </Text>
        <View style={styles.close} />
      </View>
      {!there ? (
        <Text style={[styles.message, styles.missing, { color: colors.secondary }]}>This note isn’t on this {deviceName()}.</Text>
      ) : (
        <>
          <View style={styles.bar}>
            <View style={[styles.field, { backgroundColor: colors.card, borderColor: colors.ink }]}>
              <SearchIcon color={colors.secondary} size={18} />
              <TextField
                accessibilityLabel="Search your notes"
                placeholder="Search your notes"
                placeholderTextColor={colors.secondary}
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                value={text}
                onChangeText={setText}
                style={[styles.input, { color: colors.ink }]}
              />
            </View>
          </View>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {query !== '' ? (
              matches.length > 0 ? (
                <Candidates label={`Notes matching “${query}”`} heading="Notes" notes={matches} onPick={pick} />
              ) : (
                <Text style={[styles.message, { color: colors.secondary }]}>No notes to connect match “{query}”.</Text>
              )
            ) : online === 'off' ? (
              <AiOff style={styles.off}>AI is off, so related notes don’t show. You can still search.</AiOff>
            ) : online === 'offline' ? (
              <Text style={[styles.message, { color: colors.secondary }]}>Related by meaning shows when you’re online.</Text>
            ) : related.length > 0 ? (
              <Candidates label="Related by meaning" heading="Related by meaning" notes={related} onPick={pick} />
            ) : (
              <Text style={[styles.message, { color: colors.secondary }]}>Search for a note to connect.</Text>
            )}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

function Candidates({
  label,
  heading,
  notes,
  onPick,
}: {
  label: string;
  heading: string;
  notes: ConnectionCandidate[];
  onPick(id: string): void;
}) {
  const colors = useColors();
  const large = useLargeText();
  return (
    <View accessibilityLabel={label} style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.secondary }]}>
        {heading}
      </Text>
      <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {notes.map((note, index) => (
          <Pressable
            key={note.id}
            accessibilityRole="button"
            accessibilityLabel={`Connect ${note.title}`}
            onPress={() => onPick(note.id)}
            style={[styles.row, large && stacked, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
          >
            <Text numberOfLines={2} style={[styles.title, !large && styles.grow, { color: colors.ink }]}>
              {note.title}
            </Text>
            <Text style={[styles.add, { color: colors.link }]}>Connect</Text>
          </Pressable>
        ))}
      </View>
    </View>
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
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: {
    ...readingColumn,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
  },
  field: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
  },
  input: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 16,
    padding: 0,
  },
  content: {
    ...readingColumn,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 20,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    paddingHorizontal: 4,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  list: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
  },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  grow: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  add: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
    paddingHorizontal: 4,
  },
  off: {
    paddingHorizontal: 4,
  },
  missing: {
    paddingHorizontal: 24,
    paddingTop: 16,
  },
});
