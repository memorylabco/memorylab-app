import type { NoteRef } from '@memorylab/core';
import type { RelatedNote } from '@memorylab/storage';
import { useMemo, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { MIN_WORDS, noteTitle } from '../linkPicker/notes';
import { deckChoices } from '../notes/details/choices';
import type { DraftCard, PanelSuggestions } from '../notes/details/suggestions';
import { useQuery } from '../storage/StorageProvider';
import { noteWords, useAiAllowed, useAskOnPause } from './askOnPause';
import { suggestForCapture, type CaptureInput } from './captureSuggest';
import { linkedNotes, nearestNotes } from './relatedNotes';

type NoteText = { title: string; content: string };

const mostRelated = 3;

/**
 * What the AI suggests for the note being written, as on the phone. A new note, one created in this editor, gets a
 * deck, tags and related notes to link once typing pauses; any note gets card drafts. Nothing is sent once the
 * browser has been offline since the note opened. `changed` reads the note again after each edit.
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
  const allowed = useAiAllowed();
  const [text, setText] = useState(read);
  const { data: decks } = useQuery('decks', userId);
  const { data: topics } = useQuery('topics', userId);
  const { data: knownTags } = useQuery('tags', userId);

  const sentDecks = useMemo(
    () =>
      decks && topics
        ? deckChoices(decks, topics).flatMap((choice) => (choice.id === null ? [] : [{ id: choice.id, title: choice.title }]))
        : undefined,
    [decks, topics],
  );
  const signedIn = user?.id === userId ? user : undefined;
  const ready = allowed && !!signedIn && !!sentDecks && !!knownTags;

  const ask = (kind: CaptureInput['kind'], note: NoteText, signal: AbortSignal) =>
    suggestForCapture(
      authorisedFetch(contentApiUrl, signedIn!.idToken),
      { kind, noteId: id, ...note, decks: sentDecks!, tags: knownTags! },
      signal,
    );

  const suggested = useAskOnPause(isNew && ready, text, read, (note, signal) => ask(null, note, signal));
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
  const draft: DraftCard | undefined =
    ready && noteWords(text.title, text.content).length >= MIN_WORDS
      ? async (kind, signal) => (await ask(kind, text, signal))[kind]
      : undefined;

  const panel: PanelSuggestions = isNew
    ? {
        deckId: suggested?.deckId,
        tags: (suggested?.tags ?? []).filter((tag) => knownTags?.includes(tag)),
        links: {
          linked,
          related: related.slice(0, mostRelated),
          onLink,
        },
        draft,
      }
    : { draft };

  return { panel, changed: () => setText(read()) };
}
