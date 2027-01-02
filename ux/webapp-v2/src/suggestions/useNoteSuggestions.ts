import { linkedNotes, noteTitle, nothingSettled, type ContentDocument, type NoteRef, type NoteText } from '@memorylab/core';
import type { Decided, RelatedNote } from '@memorylab/storage';
import { useMemo, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { deckChoices } from '../notes/details/choices';
import type { PanelSuggestions } from '../notes/details/suggestions';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { useAiAllowed, useAskOnPause, type Left } from './askOnPause';
import { suggestForCapture, type CaptureSuggestion } from './captureSuggest';
import { nearestNotes } from './relatedNotes';
import { useCardDraft } from './useCardDraft';

const mostRelated = 3;

const decksToSend = (...stored: Parameters<typeof deckChoices>) =>
  deckChoices(...stored).flatMap(({ id, title }) => (id === null ? [] : [{ id, title }]));

/**
 * What the AI suggests for the note being written, as on the phone. A new note, one created in this editor, gets a
 * deck, tags and related notes to link once typing pauses. Nothing is sent once the browser has been offline since
 * the note opened. Under Autopilot, a note left before its deck and tags came is still filed. Such a note, and one whose
 * text is begun here, is also given a card when it has none. `changed` reads the note again after each edit.
 */
export function useNoteSuggestions({
  userId,
  id,
  isNew,
  isBegun,
  note,
  read,
  onLink,
}: {
  userId: string;
  id: string;
  isNew: boolean;
  /** Whether the note, though created before with only a title, is first written here. */
  isBegun: boolean;
  /** The note as stored, once it is. */
  note: ContentDocument | undefined;
  read: () => NoteText;
  onLink: (note: NoteRef) => void;
}) {
  const { user } = useAuth();
  const storage = useStorage();
  const allowed = useAiAllowed();
  const [text, setText] = useState(read);
  const { data: decks } = useQuery('decks', userId);
  const { data: topics } = useQuery('topics', userId);
  const { data: knownTags } = useQuery('tags', userId);
  const { data: mode } = useQuery('aiMode', userId);
  const decided = useRef<Decided>({ deckChosen: false, settled: nothingSettled });

  const sentDecks = useMemo(() => (decks && topics ? decksToSend(decks, topics) : undefined), [decks, topics]);
  const signedIn = user?.id === userId ? user : undefined;
  // The mode too, as whether an ask on its way outlives the note depends on it.
  const ready = allowed && !!signedIn && !!sentDecks && !!knownTags && mode !== undefined;

  const suggest = (note: NoteText, signal: AbortSignal, decks = sentDecks!, tags = knownTags!) =>
    suggestForCapture(authorisedFetch(contentApiUrl, signedIn!.idToken), { noteId: id, ...note, decks, tags, suggestNewTags: true }, signal);
  // The note can be left before what the screen reads has come, so what an ask needs is read again here.
  const suggestOnceLeft = async (note: NoteText) => {
    const [decks, topics, tags] = await Promise.all([storage.read('decks', userId), storage.read('topics', userId), storage.read('tags', userId)]);
    return suggest(note, new AbortController().signal, decksToSend(decks, topics), tags);
  };
  const file = async ({ note, reply }: Left<CaptureSuggestion>) => {
    if (!reply) {
      if ((await storage.read('aiMode', userId)) !== 'autopilot') return;
      const stored = await storage.read('getDocument', userId, id);
      if (!stored || stored.isArchived === true) return;
    }
    const { deckId, tags, newTags } = await (reply ?? suggestOnceLeft(note));
    await storage.write('fileLeftNote', userId, id, note, { deckId, tags, newTags }, decided.current);
  };
  const suggested = useAskOnPause(
    isNew && ready,
    text,
    read,
    suggest,
    // Nobody is there to tell when it fails, and the note stays ungrouped.
    isNew && allowed && signedIn && mode !== 'copilot' ? (left) => void file(left).catch(() => {}) : undefined,
  );
  // A failed ask answers none, so related notes found for text since rewritten go.
  const nearest = useAskOnPause(isNew && ready, text, read, (note, signal) =>
    nearestNotes(authorisedFetch(contentApiUrl, signedIn!.idToken), id, note, signal).catch((): RelatedNote[] => []),
  );
  const { data: found } = useQuery('notesWithIds', userId, nearest?.map((note) => note.id) ?? []);
  const cards = useCardDraft({ userId, id, allowed: (isNew || isBegun) && allowed, note, text, read });
  const byId = useMemo(() => new Map(found?.map((note) => [note.id, note])), [found]);

  const linked = linkedNotes(text.content);
  // The server can return a note archived or deleted since its last pass, or since it answered.
  const related = (nearest ?? []).flatMap(({ id: near }) => {
    const note = byId.get(near);
    return note && !linked.some((link) => link.id === near) ? [{ id: near, title: noteTitle(note) }] : [];
  });
  const panel: PanelSuggestions = isNew
    ? {
        deckId: suggested?.deckId,
        decided,
        tags: suggested?.tags,
        newTags: suggested?.newTags,
        links: {
          linked,
          related: related.slice(0, mostRelated),
          onLink,
        },
        cards,
      }
    : { cards };

  return { panel, changed: () => setText(read()) };
}
