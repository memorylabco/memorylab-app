import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { noteChoices } from '@/capture/choices';
import { draftOf } from '@/capture/draft';
import { NoteForm } from '@/capture/NoteForm';
import { goBack } from '@/components/goBack';
import { BackIcon } from '@/components/icons';
import { MergeOffer } from '@/notes/MergeOffer';
import { NoteActions } from '@/notes/NoteActions';
import { NoteConnections } from '@/notes/NoteConnections';
import { titleOf } from '@/notes/notes';
import { isRevising } from '@memorylab/core';
import { archiveNote, deleteDocument, editNote, getDocument, resumeRevising, stopRevising, type Database } from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

export default function NoteScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const write = useWrite();
  const stored = useContent(
    useCallback(
      (db: Database, userId: string) => {
        const note = getDocument(db, userId, id);
        return note?.contentType === 'note' ? { note, ...noteChoices(db, userId, note.topicId) } : null;
      },
      [id],
    ),
  );
  const close = () => goBack(router, '/');

  if (!stored) return <NotOnThisPhone onBack={close} />;

  return (
    <NoteForm
      key={stored.note.id}
      heading="Edit note"
      noteId={id}
      initial={draftOf(stored.note)}
      decks={stored.decks}
      knownTags={stored.tags}
      onClose={close}
      onSave={(fields) => {
        write((db, userId) => editNote(db, userId, id, fields));
        close();
      }}
      banner={<MergeOffer noteId={id} onMerged={(keptId) => router.replace({ pathname: '/note/[id]', params: { id: keptId } })} />}
      footer={
        <>
          <NoteConnections noteId={id} title={titleOf(stored.note)} />
          <NoteActions
            title={typeof stored.note.title === 'string' ? stored.note.title : ''}
            revising={isRevising(stored.note)}
            onRevising={(revising) =>
              write((db, userId) => (revising ? resumeRevising(db, userId, id) : stopRevising(db, userId, id)))
            }
            onArchive={() => {
              write((db, userId) => archiveNote(db, userId, id));
              close();
            }}
            onDelete={() => {
              write((db, userId) => deleteDocument(db, userId, id));
              close();
            }}
          />
        </>
      }
    />
  );
}

function NotOnThisPhone({ onBack }: { onBack(): void }) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.navButton}>
          <BackIcon color={colors.ink} />
        </Pressable>
      </View>
      <Text style={[styles.body, { color: colors.secondary }]}>This note isn’t on this phone.</Text>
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
  body: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 24,
    paddingHorizontal: 20,
    paddingTop: 6,
  },
});
