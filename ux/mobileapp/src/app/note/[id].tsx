import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { noteChoices } from '@/capture/choices';
import { draftOf } from '@/capture/draft';
import { NoteForm } from '@/capture/NoteForm';
import { goBack } from '@/components/goBack';
import { BackIcon } from '@/components/icons';
import { sayArchived } from '@/components/Message';
import { Text } from '@/components/Text';
import { deckOf, restoredTo } from '@/decks/ArchivedNotes';
import { deviceName } from '@/deviceName';
import { ArchivedNotice } from '@/notes/ArchivedNotice';
import { MergeOffer } from '@/notes/MergeOffer';
import { NoteActions } from '@/notes/NoteActions';
import { NoteConnections } from '@/notes/NoteConnections';
import { titleOf } from '@/notes/notes';
import { isRevising, nextReview } from '@memorylab/core';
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
import { QuizMe } from '@/quiz/QuizMe';
import { useToday } from '@/revise/useToday';
import { useContent, useWrite } from '@/storage/useContent';
import { timesChanged } from '@/studyAi/changedNotes';
import { StudyAiButton } from '@/studyAi/StudyAiButton';
import { fonts, useColors } from '@/theme';
import { forgetWriting, notePlace } from '@/writing/keptWriting';

export default function NoteScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const write = useWrite();
  // The button a restore was pressed on, which says beside it how it went.
  const [restored, setRestored] = useState<{ by: 'notice' | 'actions'; failed: boolean } | null>(null);
  const today = useToday();
  const stored = useContent(
    useCallback(
      (db: Database, userId: string) => {
        const note = getDocument(db, userId, id);
        if (note?.contentType === 'note') return { note, changed: timesChanged(id), deck: deckOf(db, userId, note), ...noteChoices(db, userId, note.topicId) };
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
  if (!last) return mergedInto ? <Redirect href={{ pathname: '/note/[id]', params: { id: mergedInto.id } }} /> : <NotOnThisDevice onBack={close} />;
  if (!mergedInto && !('note' in stored)) return <NotOnThisDevice onBack={close} />;

  const archived = last.note.isArchived === true;
  const restore = (by: 'notice' | 'actions') => {
    write((db, userId) => restoreNote(db, userId, id));
    setRestored({ by, failed: false });
  };
  const said = (by: 'notice' | 'actions') => {
    if (restored?.by !== by) return null;
    if (restored.failed) return 'Memory Lab couldn’t restore this note. Try again.';
    return archived ? null : `Restored ${restoredTo(last.deck)}`;
  };

  return (
    <NoteForm
      // Opened again once Study AI changes the note, it puts what is written in it onto the note as that is now.
      key={`${last.note.id}/${last.changed}`}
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
              said={said('notice')}
              onRestore={() => {
                try {
                  restore('notice');
                } catch {
                  setRestored({ by: 'notice', failed: true });
                }
              }}
            />
            <StudyAiButton over={{ note: id }} beforeOpen={form.stopDictation} />
            <MergeOffer noteId={id} form={form} onMerged={open} />
          </>
        )
      }
      footer={
        !mergedInto && (
          <>
            <QuizMe scope={{ kind: 'note', noteId: id }} />
            <NoteConnections noteId={id} title={titleOf(last.note)} />
            <NoteActions
              title={typeof last.note.title === 'string' ? last.note.title : ''}
              revising={isRevising(last.note)}
              review={nextReview(last.note, today, last.deck?.archived === true)}
              onRevising={(revising) =>
                write((db, userId) => (revising ? resumeRevising(db, userId, id) : stopRevising(db, userId, id)))
              }
              archived={archived}
              restored={said('actions')}
              onArchived={(archive) => {
                if (!archive) return restore('actions');
                write((db, userId) => archiveNote(db, userId, id));
                sayArchived(titleOf(last.note), () => write((db, userId) => restoreNote(db, userId, id)));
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

function NotOnThisDevice({ onBack }: { onBack(): void }) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.navButton}>
          <BackIcon color={colors.ink} />
        </Pressable>
      </View>
      <Text style={[styles.body, { color: colors.secondary }]}>This note isn’t on this {deviceName()}.</Text>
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
