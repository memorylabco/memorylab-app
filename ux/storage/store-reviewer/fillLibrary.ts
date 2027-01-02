import {
  connection,
  initializeReviewData,
  localDate,
  rateNote,
  reviewDay,
  reviewDocument,
  schedulingSettings,
  type ContentDocument,
  type Exercise,
  type ReviewRating,
  type SavedReview,
  type StoredReviewData,
} from '@memorylab/core';

import { aiMode, amendDocument, changeSettings, getDocument, onboardingCompleted, replaceDocument, reviews, type Database } from '../src';
import type { Library, Note } from './library';

const day = 86_400_000;
// How many notes are revised on each day of a fortnight, which then repeats.
const fortnight = [6, 2, 5, 3, 7, 2, 4, 5, 2, 6, 3, 4, 2, 3];
// A note comes due every few days once those already due have run out.
const daysBetweenDue = 4;

const localTime = (now: Date, daysAgo: number, hour: number, minute: number) =>
  new Date(Math.min(now.getTime(), new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, minute).getTime()));

const textNode = (text: string) => ({ type: 'text', text });
const paragraph = (text: string) => ({ type: 'paragraph', content: [textNode(text)] });

function pageContent(blocks: Library['pages'][number]['blocks']) {
  const content: { type: string; attrs?: object; content: unknown[] }[] = [];
  for (const [kind, text] of blocks) {
    if (kind === 'li') {
      if (content.at(-1)?.type !== 'bulletList') content.push({ type: 'bulletList', content: [] });
      content.at(-1)!.content.push({ type: 'listItem', content: [paragraph(text)] });
    } else {
      content.push(kind === 'h2' ? { type: 'heading', attrs: { level: 2 }, content: [textNode(text)] } : paragraph(text));
    }
  }
  return { type: 'doc', content };
}

/** One note of each deck in turn, so that any few in a row are of several decks. */
function dealtByDeck(notes: Note[]): Note[] {
  const dealt = new Map<string, number>();
  const turn = (note: Note) => {
    const turns = dealt.get(note.deck) ?? 0;
    dealt.set(note.deck, turns + 1);
    return turns;
  };
  return notes
    .map((note) => ({ note, turn: turn(note) }))
    .sort((a, b) => a.turn - b.turn)
    .map(({ note }) => note);
}

type Revision = { note: Note; rating: ReviewRating; exercise: Exercise; minute: number };

/** What was revised on a day: the same for that day whenever it is asked, so filling again only adds the days since. */
function revisionsOn(notes: Note[], date: Date): Revision[] {
  const number = Date.parse(localDate(date)) / day;
  const round = Math.floor(number / fortnight.length);
  const turn = number % fortnight.length;
  const first = fortnight.slice(0, turn).reduce((sum, size) => sum + size, 0);
  const size = fortnight[turn]!;
  return notes.slice(first, first + size).map((note, i) => {
    const kinds = [...(note.flashcard ? ['flashcard'] : []), ...(note.cloze ? ['cloze'] : []), 'recall', 'explain'] as const;
    return {
      note,
      rating: i === round % size ? 'Hard' : 'Easy',
      exercise: { kind: kinds[(round + first + i) % kinds.length] as 'recall' },
      minute: 15 + 2 * i,
    };
  });
}

/** Brings the library to the account as of `now`: writes what is missing or changed, the days of revision since, and notes due. */
export function fillLibrary(db: Database, userId: string, library: Library, now: Date): void {
  /** Writes the document unless the account already holds these fields, and says whether it did. */
  function put(id: string, contentType: string, created: Date, fields: Record<string, unknown>): boolean {
    const held = getDocument(db, userId, id);
    if (held && Object.entries(fields).every(([name, value]) => JSON.stringify(held[name]) === JSON.stringify(value))) return false;
    replaceDocument(db, userId, { ...held, ...fields, id, userId, contentType, createdAt: held?.createdAt ?? created.getTime() } as ContentDocument);
    return true;
  }

  // A pair connected before the server reads its notes keeps its connection, so these go first.
  for (const { from, to, created, ...fields } of library.connections) {
    const each = connection(userId, { fromNoteId: from, toNoteId: to, ...fields });
    if (getDocument(db, userId, each.id)?.state !== 'applied') put(each.id, each.contentType, localTime(now, created, 20, 0), each);
  }
  for (const { id, title } of library.topics) put(id, 'topic', localTime(now, 65, 8, 0), { title });
  for (const { id, title, topicId, color, created } of library.decks)
    put(id, 'deck', localTime(now, created, 8, 0), { title, topicId, customization: { color }, isArchived: false });
  for (const { id, title, created, blocks } of library.pages)
    put(id, 'page', localTime(now, created, 19, 30), { title, parentId: null, content: pageContent(blocks), isArchived: false });
  for (const [i, { id, title, content, tags, deck, page, flashcard, cloze, created, archived = false }] of library.notes.entries()) {
    const fields = { title, content, tags, topicId: deck, referenceId: page, flashcard, cloze, isArchived: archived };
    if (!put(id, 'note', localTime(now, created, page ? 19 : 12, 40 + (i % 15)), fields)) continue;
    const { createdAt, updatedAt } = getDocument(db, userId, id)!;
    amendDocument(db, userId, id, { lastEdit: { at: createdAt, asOf: updatedAt } });
  }

  const live = dealtByDeck(library.notes.filter((note) => !note.archived));
  const revised = addRevisions(db, userId, live, library.daysRevised, now);
  const schedules = new Map(live.map(({ id }) => [id, scheduleOf(db, userId, id, revised)]));
  bringDue(schedules, library.due, now);
  for (const [id, reviewData] of schedules)
    if (JSON.stringify(reviewData) !== JSON.stringify(getDocument(db, userId, id)!.reviewData)) amendDocument(db, userId, id, { reviewData });

  if (!onboardingCompleted(db, userId) || aiMode(db, userId) !== 'copilot')
    changeSettings(db, userId, { onboardingCompleted: true, aiMode: 'copilot' });
}

/** Adds each day's revision the account lacks, and returns every review of the notes it added to. */
function addRevisions(db: Database, userId: string, notes: Note[], days: number, now: Date): Map<string, SavedReview[]> {
  const added = new Set<string>();
  const save = (doc: { id: string } & Record<string, unknown>, time: Date) => {
    if (getDocument(db, userId, doc.id)) return false;
    replaceDocument(db, userId, { ...doc, createdAt: time.getTime() } as ContentDocument);
    return true;
  };
  for (let daysAgo = days - 1; daysAgo >= 0; daysAgo--) {
    for (const { note, rating, exercise, minute } of revisionsOn(notes, localTime(now, daysAgo, 8, 0))) {
      const time = localTime(now, daysAgo, 8, minute);
      if (getDocument(db, userId, note.id)!.createdAt >= time.getTime()) continue;
      if (save(reviewDocument(userId, note.id, rating, time, exercise), time)) added.add(note.id);
      save(reviewDay(userId, time), time);
    }
  }
  const all = reviews(db, userId).sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt));
  return new Map([...added].map((id) => [id, all.filter((review) => review.noteId === id)]));
}

/** The note's schedule, worked out afresh from its reviews if any were added. */
function scheduleOf(db: Database, userId: string, id: string, revised: Map<string, SavedReview[]>): StoredReviewData {
  const note = getDocument(db, userId, id)!;
  const added = revised.get(id);
  if (note.reviewData && !added) return note.reviewData;
  const created = new Date(note.createdAt).toISOString();
  const unrevised = {
    ...initializeReviewData(),
    nextReviewDate: new Date(note.createdAt + day).toISOString(),
    createdAt: created,
    updatedAt: created,
  };
  return (added ?? []).reduce<StoredReviewData>(
    (data, { rating, reviewedAt }) => rateNote(data, rating, schedulingSettings(), new Date(reviewedAt)),
    unrevised,
  );
}

/** Makes the longest unrevised notes due until at least `fewest` are, and has one of the rest come due every few days. */
function bringDue(schedules: Map<string, StoredReviewData>, fewest: number, now: Date): void {
  const time = (date: string | undefined) => (date ? Date.parse(date) : undefined);
  const waiting = [...schedules]
    .filter(([, data]) => !((time(data.nextReviewDate) ?? Infinity) <= now.getTime()))
    .sort(([, a], [, b]) => (time(a.lastReviewDate) ?? 0) - (time(b.lastReviewDate) ?? 0));
  const short = Math.max(0, fewest - (schedules.size - waiting.length));
  waiting.forEach(([id, data], i) => {
    const next =
      i < short
        ? Math.max(time(data.lastReviewDate) ?? 0, now.getTime() - (1 + (i % 3)) * day)
        : Math.min(time(data.nextReviewDate) ?? Infinity, now.getTime() + (2 + daysBetweenDue * (i - short)) * day);
    schedules.set(id, { ...data, nextReviewDate: new Date(next).toISOString() });
  });
}
