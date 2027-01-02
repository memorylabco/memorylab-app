import { fillBlanks } from './cloze';
import type { ContentDocument } from './contentDocument';
import { clozeOf, flashcardOf, takesDraft, untouchedDraft, withoutDraft } from './draftedCard';
import { replaceNoteLinks } from './noteLinks';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const hasText = (part: string) => part.trim() !== '';

/** A note merged into another, as it was merged. */
export type MergedNote = Pick<ContentDocument, 'id'> & {
  title?: unknown;
  content?: unknown;
  tags?: unknown;
  flashcard?: any;
  cloze?: any;
  draftedCard?: any;
};

/** The notes merged into the note, as each was merged, oldest merge first. */
export const mergedNotes = (note: ContentDocument): MergedNote[] =>
  Array.isArray(note.mergedNotes) ? note.mergedNotes.filter((each): each is MergedNote => typeof each?.id === 'string') : [];

/** Whether two notes hold the same writing: title, text and the person's own cards, which a merge must never lose. */
export function sameWriting(a: MergedNote, b: MergedNote): boolean {
  const writing = (note: MergedNote) => {
    const { title, content, flashcard, cloze } = withoutDraft(note);
    return JSON.stringify([title, content, flashcard?.front, flashcard?.back, flashcard?.hint, cloze?.title, cloze?.text].map(text));
  };
  return writing(a) === writing(b);
}

function mergedTags(kept: ContentDocument, merged: MergedNote): string[] {
  const tags = new Map<string, string>();
  for (const note of [kept, merged]) {
    for (const tag of Array.isArray(note.tags) ? note.tags : []) {
      if (typeof tag === 'string' && !tags.has(tag.toLocaleLowerCase())) tags.set(tag.toLocaleLowerCase(), tag);
    }
  }
  return [...tags.values()];
}

const unlinked = (content: string, id: string) =>
  replaceNoteLinks(content, (link, written) => (link.id === id ? link.title : written));

const titleKey = (title: unknown) => text(title).normalize('NFC').toLocaleLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '');

// As every app reads them, a flashcard with only a hint is none.
const hasFlashcard = (note: MergedNote) => hasText(text(note.flashcard?.front)) || hasText(text(note.flashcard?.back));

const hasCloze = (note: MergedNote) => hasText(text(note.cloze?.text));

function flashcardText(note: MergedNote): string[] {
  const { front, back, hint } = note.flashcard;
  return [`Front: ${text(front)}`, `Back: ${text(back)}`, ...(hasText(text(hint)) ? [`Hint: ${text(hint)}`] : [])];
}

function clozeText(note: MergedNote): string[] {
  return [text(note.cloze.title), fillBlanks(text(note.cloze.text), (answer) => `**${answer}**`)];
}

/**
 * The kept note as merging the other note into it leaves it. The other note's title, unless it is the kept note's,
 * and its text follow the kept note's text. The kept note takes each kind of card it lacks, and the other note's card
 * of a kind it has follows as text. A card the AI drafted never follows as text: the other note's goes only to a kept
 * note with no card, and the kept note's gives way to the other note's own. Tags are both notes', and the rest is the
 * kept note's.
 */
export function mergedNote(kept: ContentDocument, merged: MergedNote): ContentDocument {
  const draft = untouchedDraft(kept);
  const other = untouchedDraft(merged);
  const takesOwn = draft && other !== draft && (draft === 'flashcard' ? flashcardOf(merged) : clozeOf(merged));
  const takesOther = other && !draft && takesDraft(kept);
  return {
    ...withCardsMerged(takesOwn ? withoutDraft(kept) : kept, other && !takesOther ? withoutDraft(merged) : merged),
    ...(takesOther ? { draftedCard: merged.draftedCard } : {}),
    mergedNotes: [
      ...mergedNotes(kept),
      {
        id: merged.id,
        title: merged.title,
        content: merged.content,
        tags: merged.tags,
        flashcard: merged.flashcard,
        cloze: merged.cloze,
        // Another device can merge it again from here.
        draftedCard: merged.draftedCard,
      },
    ],
  };
}

function withCardsMerged(kept: ContentDocument, merged: MergedNote): ContentDocument {
  const takesFlashcard = hasFlashcard(merged) && !hasFlashcard(kept);
  const takesCloze = hasCloze(merged) && !hasCloze(kept);
  const added = [
    titleKey(merged.title) && titleKey(merged.title) !== titleKey(kept.title) ? text(merged.title).trim() : '',
    unlinked(text(merged.content), kept.id),
    ...(hasFlashcard(merged) && !takesFlashcard ? flashcardText(merged) : []),
    ...(hasCloze(merged) && !takesCloze ? clozeText(merged) : []),
  ];
  return {
    ...kept,
    content: [unlinked(text(kept.content), merged.id), ...added].filter(hasText).join('\n\n'),
    tags: mergedTags(kept, merged),
    ...(takesFlashcard ? { flashcard: merged.flashcard } : {}),
    ...(takesCloze ? { cloze: merged.cloze } : {}),
  };
}
