import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { noteChoices } from '@/capture/choices';
import { emptyDraft } from '@/capture/draft';
import { NoteForm } from '@/capture/NoteForm';
import { rememberCapture } from '@/home/latestCapture';
import { createNote } from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';

export default function CaptureScreen() {
  const router = useRouter();
  const stored = useContent(noteChoices);
  const write = useWrite();
  const [id] = useState(randomUUID);

  return (
    <NoteForm
      heading="New note"
      noteId={id}
      initial={emptyDraft}
      drafts
      suggestions
      decks={stored.decks}
      knownTags={stored.tags}
      askToDiscard
      onClose={() => router.back()}
      onSave={(fields) => {
        write((db, userId) => createNote(db, userId, id, fields));
        void rememberCapture(id).catch(() => {});
        router.back();
      }}
    />
  );
}
