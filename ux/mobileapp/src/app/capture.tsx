import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';

import { emptyDraft } from '@/capture/draft';
import { NoteForm, type DeckOption } from '@/capture/NoteForm';
import { createNote, decks, tags } from '@/storage/content';
import type { Database } from '@/storage/database';
import { useContent, useWrite } from '@/storage/useContent';

function choices(db: Database, userId: string) {
  const deckOptions: DeckOption[] = decks(db, userId).map((deck) => ({
    id: deck.id,
    title: typeof deck.title === 'string' ? deck.title : '',
    color: (deck.customization as { color?: string } | undefined)?.color,
  }));
  return { decks: deckOptions, tags: tags(db, userId) };
}

export default function CaptureScreen() {
  const router = useRouter();
  const stored = useContent(choices);
  const write = useWrite();

  return (
    <NoteForm
      heading="New note"
      initial={emptyDraft}
      decks={stored.decks}
      knownTags={stored.tags}
      onClose={() => router.back()}
      onSave={(fields) => {
        write((db, userId) => createNote(db, userId, randomUUID(), fields));
        router.back();
      }}
    />
  );
}
