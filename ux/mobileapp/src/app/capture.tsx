import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';

import { noteChoices } from '@/capture/choices';
import { emptyDraft } from '@/capture/draft';
import { NoteForm } from '@/capture/NoteForm';
import { createNote } from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';

export default function CaptureScreen() {
  const router = useRouter();
  const stored = useContent(noteChoices);
  const write = useWrite();

  return (
    <NoteForm
      heading="New note"
      initial={emptyDraft}
      drafts
      suggestions
      decks={stored.decks}
      knownTags={stored.tags}
      askToDiscard
      onClose={() => router.back()}
      onSave={(fields) => {
        write((db, userId) => createNote(db, userId, randomUUID(), fields));
        router.back();
      }}
    />
  );
}
