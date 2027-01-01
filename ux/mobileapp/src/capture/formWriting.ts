import { nothingSettled, type SettledFiling } from '@memorylab/core';

import { cardWritingFor, draftChanged, kindsChanged, ontoCards, ontoNote, type CardKind, type CardWriting, type NoteDraft, type NoteField } from './draft';

/** What a form left on the phone held. */
export type FormWriting = {
  /** The id a new note is to be saved with, by which what was written about it elsewhere is found again. */
  newNoteId?: string;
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

const onNote = (left: FormWriting | undefined, note: NoteDraft): FormWriting => (left ? ontoNoteNow(left, note) : unwritten(note));

const orNothing = (form: FormWriting) => (form.card || draftChanged(form.draft, form.saved) ? form : null);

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
  const clashes = left.clashes.filter((field) => field !== 'title' && field !== 'content');
  return orNothing({ ...left, draft: { ...left.draft, title, content }, clashes });
}

/** What was left of a note as an editor of its title and text opens, and how each of its changes joins the rest. */
export function textLeft(left: FormWriting | undefined, note: NoteDraft) {
  const form = onNote(left, note);
  return {
    title: form.draft.title,
    content: form.draft.content,
    clashes: form.clashes,
    beside: besideText(form),
    with: (text: { title: string; content: string }): FormWriting => ({ ...form, draft: { ...form.draft, ...text } }),
  };
}

/**
 * What was left of a note as the editor of one of its cards opens. `beside` is the rest, which that editor doesn't
 * show: it stays once the card is discarded, and `besideSaved` once it is saved.
 */
export function cardLeft(left: FormWriting | undefined, note: NoteDraft, kind: CardKind) {
  const form = onNote(left, note);
  const other = kind === 'flashcard' ? 'cloze' : 'flashcard';
  const halfWritten = form.card ? kindsChanged(form.card, form.draft) : [];
  const removed = form.saved[kind] !== undefined && form.draft[kind] === undefined;
  // A card removed in Edit note but not saved is still the one being revised.
  const shown = halfWritten.includes(kind) ? form.card! : cardWritingFor(kind, removed ? note : form.draft);
  const card: CardWriting = { ...cardWritingFor(kind, note), [kind]: shown[kind] };

  const without = (draft: NoteDraft) =>
    orNothing({
      ...form,
      draft,
      card: halfWritten.includes(other) ? { ...cardWritingFor(other, draft), [other]: form.card![other] } : null,
      clashes: form.clashes.filter((field) => field !== kind || draft[kind] !== form.saved[kind]),
      cardClashes: form.cardClashes.filter((clash) => clash !== kind),
    });
  const asStored = { ...form.draft, [kind]: form.saved[kind] };
  return {
    card: kindsChanged(card, note).length > 0 ? card : null,
    clashes: form.cardClashes.includes(kind) || form.clashes.includes(kind) ? [kind] : [],
    beside: without(removed ? form.draft : asStored),
    besideSaved: without(asStored),
    with: (writing: CardWriting): FormWriting => {
      const card = { ...cardWritingFor(kind, form.draft), ...(halfWritten.includes(other) && { [other]: form.card![other] }), [kind]: writing[kind] };
      return { ...form, card: kindsChanged(card, form.draft).length > 0 ? card : null };
    },
  };
}
