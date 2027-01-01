import { nothingSettled, type SettledFiling } from '@memorylab/core';

import { draftChanged, ontoCards, ontoNote, type CardKind, type CardWriting, type NoteDraft, type NoteField } from './draft';

/** What a form left on the phone held. */
export type FormWriting = {
  /** The note as the form opened with it. */
  opened: NoteDraft;
  saved: NoteDraft;
  draft: NoteDraft;
  card: CardWriting | null;
  deckChosen: boolean;
  settled: SettledFiling;
  /** Whether the phone was offline at any point as it was written. */
  wasOffline?: boolean;
  /** The fields the draft changes that were changed somewhere else too. */
  clashes: NoteField[];
  /** The same of the cards being written. */
  cardClashes: CardKind[];
};

/** Puts what a form left onto its note as that is now. */
export function ontoNoteNow(left: FormWriting, note: NoteDraft): FormWriting {
  if (!draftChanged(note, left.opened)) return left;
  const { draft, clashes } = ontoNote(left.draft, left.saved, note);
  const { card, clashes: cardClashes } = left.card ? ontoCards(left.card, left.draft, draft) : { card: null, clashes: [] };
  return {
    ...left,
    opened: note,
    saved: note,
    draft,
    card,
    clashes: [...left.clashes, ...clashes],
    cardClashes: [...left.cardClashes, ...cardClashes],
  };
}

const unwritten = (note: NoteDraft): FormWriting => ({
  opened: note,
  saved: note,
  draft: note,
  card: null,
  deckChosen: false,
  settled: nothingSettled,
  clashes: [],
  cardClashes: [],
});

/**
 * What was left of a note, apart from its title and text: null if nothing else was. An editor of the title and text
 * alone doesn't show it, so it stays when they are saved or discarded.
 */
export function besideText(left: FormWriting): FormWriting | null {
  const { title, content } = left.saved;
  const draft = { ...left.draft, title, content };
  if (!left.card && !draftChanged(draft, left.saved)) return null;
  return { ...left, draft, clashes: left.clashes.filter((field) => field !== 'title' && field !== 'content') };
}

/** What was left of a note as an editor of its title and text opens, and how each of its changes joins the rest. */
export function textLeft(left: FormWriting | undefined, note: NoteDraft) {
  const form = left ? ontoNoteNow(left, note) : unwritten(note);
  return {
    title: form.draft.title,
    content: form.draft.content,
    clashes: form.clashes,
    beside: besideText(form),
    with: (text: { title: string; content: string }): FormWriting => ({ ...form, draft: { ...form.draft, ...text } }),
  };
}
