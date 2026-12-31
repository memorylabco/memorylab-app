import type { Draft, DraftedNote, DraftMark, Message } from '@memorylab/agent';
import { archivedDecks, getDocument, type Database } from '@memorylab/storage';

import { noteChoices } from '@/capture/choices';
import { draftOf, type NoteDraft } from '@/capture/draft';

/** The note form's fields for a draft. */
export function noteDraftOf(draft: DraftedNote): NoteDraft {
  return {
    title: draft.title,
    content: draft.content,
    deckId: draft.deckId,
    tags: draft.tags,
    ...(draft.flashcard ? { flashcard: { ...draft.flashcard } } : { cloze: { title: '', text: draft.cloze.text } }),
  };
}

/** The decks and tags drafts are shown with. `named` holds archived decks too, which a draft or its note can be in. */
export function draftChoices(db: Database, userId: string) {
  const { decks, tags } = noteChoices(db, userId);
  const archived = archivedDecks(db, userId).flatMap((deck) => noteChoices(db, userId, deck.id).decks.filter(({ id }) => id === deck.id));
  return { decks, tags, named: [...decks, ...archived] };
}

/** What a draft's card shows: the note it was saved as, which the user can have edited first, or the draft. */
export function shownNote(db: Database, userId: string, draft: Draft): NoteDraft {
  const note = draft.status === 'saved' ? getDocument(db, userId, draft.noteId) : undefined;
  return note ? draftOf(note) : noteDraftOf(draft);
}

/** The ids of the drafts a later answer changed. */
export function replacedDrafts(history: Message[]): Set<string> {
  return new Set(
    history.flatMap((message) => (message.role === 'assistant' ? (message.drafts ?? []).flatMap((draft) => draft.replaces ?? []) : [])),
  );
}

/** The history with what the user did with each draft in `marks`, by the draft's id. */
export function withMarks(history: Message[], marks: Map<string, DraftMark>): Message[] {
  return history.map((message) =>
    message.role === 'assistant' && message.drafts
      ? { ...message, drafts: message.drafts.map((draft) => (marks.has(draft.id) ? marked(draft, marks.get(draft.id)!) : draft)) }
      : message,
  );
}

function marked(draft: Draft, mark: DraftMark): Draft {
  const { status: _status, noteId: _noteId, ...note } = draft as Draft & { noteId?: string };
  return { ...note, ...mark } as Draft;
}

/** The drafts that Save would save: neither saved, removed nor changed later. */
export const toSave = (drafts: Draft[], replaced: Set<string>) =>
  drafts.filter((draft) => draft.status === 'drafted' && !replaced.has(draft.id));
