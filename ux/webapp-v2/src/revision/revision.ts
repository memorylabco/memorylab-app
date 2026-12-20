import {
  byDueDate,
  deckColor,
  reviewRatings,
  schedulingSettings,
  type ContentDocument,
  type ExerciseKind,
  type ReviewRating,
  type SchedulingSettings,
} from '@memorylab/core';

/** The picker's and the session URL's key for due notes in no deck. */
export const ungroupedKey = 'none';

// The web's default when the settings hold no revisionNotesCount.
const defaultSessionLimit = 10;

export type RevisionSettings = SchedulingSettings & { sessionLimit: number };

/** Reads the settings document, where `revisionNotesCount` is the notes per session; zero or less means no limit. */
export function revisionSettings(settings: ContentDocument | undefined): RevisionSettings {
  const limit = settings?.revisionNotesCount;
  return {
    ...schedulingSettings(settings),
    sessionLimit: typeof limit === 'number' && Number.isFinite(limit) ? limit : defaultSessionLimit,
  };
}

export function sessionSize(available: number, sessionLimit: number) {
  return sessionLimit > 0 ? Math.min(available, sessionLimit) : available;
}

export function ratingsOffered({ forgotButton }: SchedulingSettings): ReviewRating[] {
  return reviewRatings.filter((rating) => forgotButton || rating !== 'Forgot');
}

export type DeckRow = { key: string; title: string; topic?: string; color?: string; due: number };

const titleOf = (doc: ContentDocument | undefined, fallback: string) =>
  typeof doc?.title === 'string' && doc.title.trim() ? doc.title : fallback;

/** A note in a deck that was deleted, or that never reached this browser, counts as in none. */
function deckKey(note: ContentDocument, deckIds: ReadonlySet<string>) {
  return typeof note.topicId === 'string' && deckIds.has(note.topicId) ? note.topicId : ungroupedKey;
}

/** Each topic's path from its top topic down, by id. */
export function topicPaths(topics: ContentDocument[]) {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const path = (topic: ContentDocument) => {
    const titles = [titleOf(topic, 'Untitled topic')];
    const seen = new Set([topic.id]);
    let parent = byId.get(topic.parentId);
    while (parent && !seen.has(parent.id)) {
      titles.unshift(titleOf(parent, 'Untitled topic'));
      seen.add(parent.id);
      parent = byId.get(parent.parentId);
    }
    return titles.join(' › ');
  };
  return new Map(topics.map((topic) => [topic.id, path(topic)]));
}

/** Every deck, those with notes due first, then Ungrouped if any note due is in no deck. */
export function deckRows(decks: ContentDocument[], topics: ContentDocument[], due: ContentDocument[]): DeckRow[] {
  const deckIds = new Set(decks.map((deck) => deck.id));
  const paths = topicPaths(topics);
  const counts = new Map<string, number>();
  for (const note of due) {
    const key = deckKey(note, deckIds);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows: DeckRow[] = decks
    .map((deck) => ({
      key: deck.id,
      title: titleOf(deck, 'Untitled deck'),
      topic: paths.get(deck.topicId),
      color: deckColor(deck),
      due: counts.get(deck.id) ?? 0,
    }))
    .sort((a, b) => Number(b.due > 0) - Number(a.due > 0) || a.title.localeCompare(b.title));
  const loose = counts.get(ungroupedKey);
  if (loose) rows.splice(rows.filter((row) => row.due > 0).length, 0, { key: ungroupedKey, title: 'Ungrouped', due: loose });
  return rows;
}

/** The notes due in the picked decks, soonest due first, up to the session limit. */
export function deckSession(
  due: ContentDocument[],
  decks: ContentDocument[],
  picked: ReadonlySet<string>,
  sessionLimit: number,
): ContentDocument[] {
  const deckIds = new Set(decks.map((deck) => deck.id));
  const notes = due.filter((note) => picked.has(deckKey(note, deckIds))).sort(byDueDate);
  return notes.slice(0, sessionSize(notes.length, sessionLimit));
}

/**
 * The given notes in their order, leaving out any deleted, archived, in an archived deck or not a note, up to the
 * session limit.
 */
export function givenSession(
  found: (ContentDocument | undefined)[],
  sessionLimit: number,
  archivedDeckIds: ReadonlySet<string>,
): ContentDocument[] {
  const notes = found.filter(
    (doc): doc is ContentDocument =>
      doc?.contentType === 'note' &&
      doc.isArchived !== true &&
      doc._deleted !== true &&
      !(typeof doc.topicId === 'string' && archivedDeckIds.has(doc.topicId)),
  );
  const once = [...new Map(notes.map((note) => [note.id, note])).values()];
  return once.slice(0, sessionSize(once.length, sessionLimit));
}

export type Exercise = Extract<ExerciseKind, 'flashcard' | 'cloze' | 'recall'>;

// The order the web picks a note's exercise in.
export function exerciseOf(note: ContentDocument): Exercise {
  if (note.flashcard?.front || note.flashcard?.back) return 'flashcard';
  if (note.cloze?.text) return 'cloze';
  return 'recall';
}

export type ClozePart = { text: string } | { answer: string; blank: number };

export function clozeParts(text: string): ClozePart[] {
  const parts: ClozePart[] = [];
  let last = 0;
  let blank = 0;
  for (const match of text.matchAll(/\{\{([^}]+)\}\}/g)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ answer: match[1], blank: ++blank });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function gapLabel(days: number) {
  if (days <= 1) return 'Tomorrow';
  if (days < 30) return `Next in ${days} days`;
  if (days < 365) {
    const months = Math.round(days / 30);
    return `Next in ${months} ${months === 1 ? 'month' : 'months'}`;
  }
  const years = Math.round(days / 365);
  return `Next in ${years} ${years === 1 ? 'year' : 'years'}`;
}

export function notes(count: number) {
  return `${count} ${count === 1 ? 'note' : 'notes'}`;
}

export function minutesFor(count: number) {
  return Math.max(1, Math.round(count / 2));
}

export function noteTitle(note: ContentDocument) {
  return titleOf(note, 'Untitled note');
}
