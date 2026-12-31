import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { noteChoices } from '@/capture/choices';
import { draftOf } from '@/capture/draft';
import { NoteForm } from '@/capture/NoteForm';
import { goBack } from '@/components/goBack';
import { BackIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { deckOf, restoredTo } from '@/decks/ArchivedNotes';
import { ArchivedNotice } from '@/notes/ArchivedNotice';
import { MergeOffer } from '@/notes/MergeOffer';
import { NoteActions } from '@/notes/NoteActions';
import { NoteConnections } from '@/notes/NoteConnections';
import { titleOf } from '@/notes/notes';
import { isRevising } from '@memorylab/core';
import {
  archiveNote,
  deleteDocument,
  editNote,
  getDocument,
  noteMergedInto,
  restoreNote,
  resumeRevising,
  stopRevising,
  type Database,
} from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { forgetWriting, notePlace } from '@/writing/keptWriting';

export default function NoteScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const write = useWrite();
  // What a restore did, shown beside the button that was pressed.
  const [said, setSaid] = useState<{ text: string; by: 'notice' | 'actions' } | null>(null);
  const stored = useContent(
    useCallback(
      (db: Database, userId: string) => {
        const note = getDocument(db, userId, id);
        if (note?.contentType === 'note') return { note, ...noteChoices(db, userId, note.topicId) };
        const keptId = noteMergedInto(db, userId, id);
        const kept = keptId ? getDocument(db, userId, keptId) : undefined;
        return { mergedInto: kept ? { id: kept.id, title: titleOf(kept) } : undefined };
      },
      [id],
    ),
  );
  // The note as last shown, so writing in it outlives a merge made elsewhere.
  const shown = useRef<Extract<typeof stored, { note: unknown }> | null>(null);
  if ('note' in stored) shown.current = stored;
  const close = () => goBack(router, '/');
  const open = (noteId: string) => router.replace({ pathname: '/note/[id]', params: { id: noteId } });

  const mergedInto = 'note' in stored ? undefined : stored.mergedInto;
  const last = shown.current;
  if (!last) return mergedInto ? <Redirect href={{ pathname: '/note/[id]', params: { id: mergedInto.id } }} /> : <NotOnThisPhone onBack={close} />;
  if (!mergedInto && !('note' in stored)) return <NotOnThisPhone onBack={close} />;

  const archived = last.note.isArchived === true;
  const restore = (by: 'notice' | 'actions') => {
    const deck = write((db, userId) => deckOf(db, userId, restoreNote(db, userId, id)));
    setSaid({ text: `Restored ${restoredTo(deck)}`, by });
  };

  return (
    <NoteForm
      key={last.note.id}
      heading="Edit note"
      place={notePlace(id)}
      discards="changes"
      noteId={id}
      initial={draftOf(last.note)}
      decks={last.decks}
      knownTags={last.tags}
      onClose={close}
      onSave={(fields) => {
        write((db, userId) =>
          db.transaction((tx) => {
            editNote(tx, userId, id, fields);
            forgetWriting(tx, userId, notePlace(id));
          }),
        );
        close();
      }}
      saveDisabled={!!mergedInto}
      banner={(form) =>
        mergedInto ? (
          <MergedElsewhere edited={form.edited} into={mergedInto} onOpen={() => open(mergedInto.id)} />
        ) : (
          <>
            <ArchivedNotice
              archived={archived}
              said={said?.by === 'notice' ? said.text : null}
              onRestore={() => {
                try {
                  restore('notice');
                } catch {
                  setSaid({ text: 'Memory Lab couldn’t restore this note. Try again.', by: 'notice' });
                }
              }}
            />
            <MergeOffer noteId={id} form={form} onMerged={open} />
          </>
        )
      }
      footer={
        !mergedInto && (
          <>
            <NoteConnections noteId={id} title={titleOf(last.note)} />
            <NoteActions
              title={typeof last.note.title === 'string' ? last.note.title : ''}
              revising={isRevising(last.note)}
              onRevising={(revising) =>
                write((db, userId) => (revising ? resumeRevising(db, userId, id) : stopRevising(db, userId, id)))
              }
              archived={archived}
              restored={said?.by === 'actions' ? said.text : null}
              onArchived={(archive) => {
                if (!archive) return restore('actions');
                write((db, userId) => archiveNote(db, userId, id));
                close();
              }}
              onDelete={() => {
                write((db, userId) =>
                  db.transaction((tx) => {
                    deleteDocument(tx, userId, id);
                    forgetWriting(tx, userId, notePlace(id));
                  }),
                );
                close();
              }}
            />
          </>
        )
      }
    />
  );
}

/** Opens the note this one was merged into, once it is the screen shown, unless the form holds writing the merge didn't take. */
function MergedElsewhere({ edited, into, onOpen }: { edited: boolean; into: { id: string; title: string }; onOpen(): void }) {
  const colors = useColors();
  useFocusEffect(
    useCallback(() => {
      if (!edited) onOpen();
    }, [edited]),
  );
  if (!edited) return null;
  return (
    <View accessibilityRole="alert" style={[styles.merged, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <Text style={[styles.mergedText, { color: colors.ink }]}>
        {`This note was merged into “${into.title}”, without the changes you made here since. Copy what you need into it.`}
      </Text>
      <Pressable accessibilityRole="link" accessibilityLabel={`Open “${into.title}”`} onPress={onOpen} hitSlop={4}>
        <Text style={[styles.mergedLink, { color: colors.link }]}>{`Open “${into.title}”`}</Text>
      </Pressable>
    </View>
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
  merged: {
    gap: 8,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  mergedText: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  mergedLink: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 24,
    paddingHorizontal: 20,
    paddingTop: 6,
  },
});
