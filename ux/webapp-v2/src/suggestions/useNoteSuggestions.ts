import { nothingSettled, type NoteRef } from '@memorylab/core';
import type { RelatedNote } from '@memorylab/storage';
import { useMemo, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { noteTitle } from '../linkPicker/notes';
import { deckChoices } from '../notes/details/choices';
import type { PanelSuggestions } from '../notes/details/suggestions';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { useAiAllowed, useAskOnPause, type Left } from './askOnPause';
import { suggestForCapture, type CaptureSuggestion } from './captureSuggest';
import type { Decided } from './fileLeftNote';
import type { NoteText } from './noteWords';
import { linkedNotes, nearestNotes } from './relatedNotes';

const mostRelated = 3;

/**
 * What the AI suggests for the note being written, as on the phone. A new note, one created in this editor, gets a
 * deck, tags and related notes to link once typing pauses. Nothing is sent once the browser has been offline since
 * the note opened. Under Autopilot, a note left before its deck and tags came is still filed. `changed` reads the
 * note again after each edit.
 */
export function useNoteSuggestions({
  userId,
  id,
  isNew,
  read,
  onLink,
}: {
  userId: string;
  id: string;
  isNew: boolean;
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

  const sentDecks = useMemo(
    () =>
      decks && topics
        ? deckChoices(decks, topics).flatMap((choice) => (choice.id === null ? [] : [{ id: choice.id, title: choice.title }]))
        : undefined,
    [decks, topics],
  );
  const signedIn = user?.id === userId ? user : undefined;
  const ready = allowed && !!signedIn && !!sentDecks && !!knownTags;

  const suggest = (note: NoteText, signal: AbortSignal) =>
    suggestForCapture(
      authorisedFetch(contentApiUrl, signedIn!.idToken),
      { noteId: id, ...note, decks: sentDecks!, tags: knownTags!, suggestNewTags: true },
      signal,
    );
  const file = async ({ note, reply }: Left<CaptureSuggestion>) => {
    if (!reply) {
      const stored = await storage.read('getDocument', userId, id);
      if (!stored || stored.isArchived === true) return;
    }
    const { deckId, tags, newTags } = await (reply ?? suggest(note, new AbortController().signal));
    await storage.write('fileLeftNote', userId, id, note, { deckId, tags, newTags }, decided.current);
  };
  const suggested = useAskOnPause(
    isNew && ready,
    text,
    read,
    suggest,
    // Nobody is there to tell when it fails, and the note stays ungrouped.
    mode === 'autopilot' ? (left) => void file(left).catch(() => {}) : undefined,
  );
  // A failed ask answers none, so related notes found for text since rewritten go.
  const nearest = useAskOnPause(isNew && ready, text, read, (note, signal) =>
    nearestNotes(authorisedFetch(contentApiUrl, signedIn!.idToken), id, note, signal).catch((): RelatedNote[] => []),
  );
  const { data: found } = useQuery('notesWithIds', userId, nearest?.map((note) => note.id) ?? []);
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
      }
    : {};

  return { panel, changed: () => setText(read()) };
}
