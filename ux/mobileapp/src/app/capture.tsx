import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { noteChoices } from '@/capture/choices';
import { emptyDraft } from '@/capture/draft';
import type { FormWriting } from '@/capture/formWriting';
import { NoteForm } from '@/capture/NoteForm';
import { rememberCapture } from '@/home/latestCapture';
import { createNote } from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';
import { forgetWriting, newNotePlace } from '@/writing/keptWriting';
import { useWritingLeft } from '@/writing/useKeptWriting';

export default function CaptureScreen() {
  const router = useRouter();
  const { deck } = useLocalSearchParams<{ deck?: string }>();
  const stored = useContent(useCallback((db, userId) => noteChoices(db, userId, deck), [deck]));
  const write = useWrite();
  const left = useWritingLeft<FormWriting>(newNotePlace);
  const [id] = useState(() => left?.newNoteId ?? randomUUID());
  const deckId = stored.decks.find((option) => option.id === deck)?.id ?? null;

  return (
    <NoteForm
      heading="New note"
      place={newNotePlace}
      discards="note"
      noteId={id}
      initial={{ ...emptyDraft, deckId }}
      suggestions
      decks={stored.decks}
      knownTags={stored.tags}
      onClose={() => router.back()}
      onSave={(fields) => {
        write((db, userId) =>
          db.transaction((tx) => {
            createNote(tx, userId, id, fields);
            forgetWriting(tx, userId, newNotePlace);
          }),
        );
        void rememberCapture(id).catch(() => {});
        router.back();
      }}
    />
  );
}
