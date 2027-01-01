import { formulasForNote } from '@memorylab/core/formulas';
import { getDocument, type NoteFields } from '@memorylab/storage';
import { setStringAsync } from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Modal, StyleSheet, View } from 'react-native';

import type { NoteDraft } from '@/capture/draft';
import { NoteForm, type NoteFormHandle } from '@/capture/NoteForm';
import { PillButton } from '@/capture/parts';
import { CheckIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { answerNotePlace, writingLeft } from '@/writing/keptWriting';
import { draftChoices } from './draftNotes';
import { noteFiled, type StudyAi } from './useStudyAi';

const SAID_FOR = 2_000;

type Props = {
  threadId: string;
  /** The answer's place in its thread. */
  at: number;
  /** The answer's markdown, as it is shown. */
  text: string;
  /** Whether the answer only speaks of drafts or of changes made, so there is nothing in it to make a note of. */
  onlyCopy: boolean;
  ai: StudyAi;
  /** Called as the note form opens over the conversation. */
  beforeEdit(): void;
  /** What else can be done with the answer. */
  children?: ReactNode;
};

/** Keeps an answer: a copy of it, or a note made from it, which is checked in the note form before it is saved. */
export function AnswerActions({ threadId, at, text, onlyCopy, ai, beforeEdit, children }: Props) {
  const colors = useColors();
  const userId = useUserId();
  const [copied, setCopied] = useState<boolean | null>(null);
  const place = answerNotePlace(threadId, at);
  // A note left while it was being edited opens again.
  const [making, setMaking] = useState(() => !onlyCopy && writingLeft(appDatabase(), userId, place) !== undefined);
  const batch = ai.answerSaved(at);
  const undo = ai.undoState(batch);
  const kept = undo?.status === 'undone' && undo.kept > 0;
  const saved = batch !== undefined && (undo?.status !== 'undone' || kept);

  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), SAID_FOR);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const done = await setStringAsync(text).catch(() => false);
    setCopied(done);
    AccessibilityInfo.announceForAccessibility(done ? 'Answer copied' : 'Couldn’t copy the answer');
  };

  return (
    <View style={styles.actions}>
      {saved ? (
        <View style={styles.saved}>
          <CheckIcon color={colors.link} />
          <Text style={[styles.status, { color: colors.ink }]}>
            {kept ? 'Saved as a note. You’ve changed it since, so Undo left it as it is.' : 'Saved as a note'}
          </Text>
          {!kept && <PillButton label="Undo" variant="plain" disabled={undo?.status === 'undoing'} onPress={() => void ai.undo(batch)} />}
        </View>
      ) : (
        !onlyCopy && (
          <PillButton
            label="Save as note"
            variant="outline"
            onPress={() => {
              beforeEdit();
              setMaking(true);
            }}
          />
        )
      )}
      {undo?.status === 'failed' && (
        <Text accessibilityRole="alert" style={[styles.status, { color: colors.ink }]}>
          Memory Lab couldn’t take the note back. Try again.
        </Text>
      )}
      <PillButton
        label={copied === null ? 'Copy' : copied ? 'Copied' : 'Couldn’t copy'}
        accessibilityLabel="Copy answer"
        variant="plain"
        onPress={() => void copy()}
      />
      {children}
      {making && (
        <AnswerNote
          threadId={threadId}
          place={place}
          content={formulasForNote(text)}
          onSave={(noteId, fields) => {
            ai.saveAnswer(at, noteId, fields, place);
            setMaking(false);
          }}
          onClose={() => setMaking(false)}
        />
      )}
    </View>
  );
}

type NoteProps = {
  threadId: string;
  place: string;
  content: string;
  onSave(noteId: string, fields: NoteFields): void;
  onClose(): void;
};

/** The note form over the conversation, with the answer as a new note titled after its thread. */
function AnswerNote({ threadId, place, content, onSave, onClose }: NoteProps) {
  const userId = useUserId();
  const stored = useContent(draftChoices);
  const form = useRef<NoteFormHandle>(null);
  const [noteId] = useState(randomUUID);
  const [initial] = useState((): NoteDraft => {
    const name = getDocument(appDatabase(), userId, threadId)?.name;
    return { title: typeof name === 'string' && name !== 'New thread' ? name : '', content, deckId: null, tags: [] };
  });
  return (
    <Modal visible animationType="slide" onRequestClose={() => form.current?.back()}>
      <NoteForm
        ref={form}
        heading="New note"
        place={place}
        discards="changes"
        inModal
        noteId={noteId}
        isNew
        onFiled={(filed) => noteFiled(noteId, filed)}
        initial={initial}
        suggestions
        linksAsText
        decks={stored.decks}
        knownTags={stored.tags}
        onClose={onClose}
        onSave={(fields) => onSave(noteId, fields)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  // Without a width, React Native puts Undo on a second line even where there is room beside the text.
  saved: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  status: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    lineHeight: 18,
  },
});
