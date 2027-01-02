import { CARD_WORDS, draftCard, takesDraft, type Card, type ContentDocument, type NoteText } from '@memorylab/core';
import { useEffect, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { useStorage } from '../storage/StorageProvider';
import { useAskOnPause } from './askOnPause';
import { draftForNote } from './draftForNote';

/** What the note's cards tell the drafting of one. */
export type CardDrafting = {
  /** Whether the person is writing a card, which a draft waits for. */
  setWriting: (writing: boolean) => void;
  /** Called as the person asks for a draft of their own, which then stays as the note's text changes. */
  choose: () => void;
};

/**
 * Drafts a card for a note being written, while it has none of the person's, once typing pauses and again once the
 * note changes substantially, or for the text it was left with. It is asked for apart from the deck and tags, which
 * then come though the draft fails.
 */
export function useCardDraft({
  userId,
  id,
  allowed,
  note,
  text,
  read,
}: {
  userId: string;
  id: string;
  allowed: boolean;
  /** The note as stored, once it is. */
  note: ContentDocument | undefined;
  text: NoteText;
  read: () => NoteText;
}): CardDrafting {
  const { user } = useAuth();
  const storage = useStorage();
  const [writing, setWriting] = useState(false);
  const [chosen, setChosen] = useState(false);
  const signedIn = user?.id === userId ? user : undefined;
  const drafting = allowed && !!signedIn && !chosen && text.content.trim() !== '' && (!note || takesDraft(note));
  const send = () => authorisedFetch(contentApiUrl, signedIn!.idToken);

  const drafted = useAskOnPause(
    drafting,
    text,
    read,
    async (asked, signal): Promise<{ asked: NoteText; card: Card | null }> => ({ asked, card: await draftCard(send(), { noteId: id, ...asked }, 'pick', signal) }),
    drafting && !writing ? ({ note, reply }) => void draftForNote(storage, send(), userId, id, note, reply?.then(({ card }) => card)) : undefined,
    CARD_WORDS,
  );
  useEffect(() => {
    if (!drafted || !drafting || writing) return;
    // The note is saved without it when this fails.
    storage.write('keepDraft', userId, id, drafted.asked, drafted.card).catch(() => {});
  }, [drafted, writing]);

  return { setWriting, choose: () => setChosen(true) };
}
