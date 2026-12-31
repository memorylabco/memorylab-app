import {
  initializeReviewData,
  isRevising,
  laterWrite,
  mergedNote,
  mergedNotes,
  sameWriting,
  searchRank,
  searchTerms,
  searchText,
  tagsText,
  withoutEscapes,
  lastEditAfter,
  rateNote,
  reviewDay,
  reviewDayType,
  reviewDocument,
  reviewType,
  type Checkpoint,
  type ContentDocument,
  type Exercise,
  type ReviewRating,
  type SavedReview,
  type SchedulingSettings,
} from '@memorylab/core';
import { and, asc, count, desc, eq, inArray, isNull, lt, lte, notExists, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';

import { markUncleared } from './clearing';
import type { Database } from './database';
import { agentCheckpoints, agentCheckpointWrites, content, syncCheckpoints } from './schema';
import { bestFirst, columnsHoldWords } from './search';

export type NewDocument = Pick<ContentDocument, 'id' | 'userId' | 'contentType'> & Record<string, unknown>;

function lowered(value: unknown) {
  return typeof value === 'string' ? value.toLowerCase() : '';
}

const loweredMarkdown = (value: unknown) => (typeof value === 'string' ? withoutEscapes(value).toLowerCase() : '');

// SQLite's lower() and LIKE fold only ASCII, so search matches on copies lowered here.
function loweredColumns(doc: ContentDocument) {
  return {
    titleLower: lowered(doc.title),
    contentLower: loweredMarkdown(doc.content),
    frontLower: loweredMarkdown(doc.flashcard?.front),
    backLower: loweredMarkdown(doc.flashcard?.back),
    clozeLower: loweredMarkdown(doc.cloze?.text),
    tagsLower: tagsText(doc.tags).toLowerCase(),
  };
}

function columnsOf(doc: ContentDocument, pendingPush = true) {
  return {
    userId: doc.userId,
    id: doc.id,
    document: doc,
    contentType: doc.contentType,
    deleted: doc._deleted === true,
    archived: doc.isArchived === true,
    topicId: typeof doc.topicId === 'string' ? doc.topicId : null,
    nextReviewDate: typeof doc.reviewData?.nextReviewDate === 'string' ? doc.reviewData.nextReviewDate : null,
    ...loweredColumns(doc),
    pendingPush,
  };
}

export function fillLoweredColumns(db: Database): void {
  const rows = db
    .select({ userId: content.userId, id: content.id, document: content.document })
    .from(content)
    .where(or(isNull(content.frontLower), isNull(content.tagsLower)))
    .all();
  db.transaction((tx) => {
    for (const row of rows) {
      tx.update(content)
        .set(loweredColumns(row.document))
        .where(and(eq(content.userId, row.userId), eq(content.id, row.id)))
        .run();
    }
  });
}

export function createDocument(db: Database, doc: NewDocument): ContentDocument {
  const now = Date.now();
  const created: ContentDocument = { ...doc, createdAt: now, updatedAt: now, _deleted: false };
  db.insert(content).values(columnsOf(created)).run();
  return created;
}

function stored(db: Database, userId: string, id: string) {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get()?.document;
}

function writeChanges(
  db: Database,
  userId: string,
  id: string,
  changesTo: (current: ContentDocument) => Partial<ContentDocument>,
): ContentDocument {
  const current = stored(db, userId, id);
  if (!current) throw new Error(`No document ${id} for this user`);
  const updated: ContentDocument = {
    ...current,
    ...changesTo(current),
    id,
    userId,
    createdAt: current.createdAt,
  };
  db.update(content)
    .set(columnsOf(updated))
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .run();
  return updated;
}

export function updateDocument(
  db: Database,
  userId: string,
  id: string,
  changes: Partial<ContentDocument>,
): ContentDocument {
  const updatedAt = Date.now();
  return writeChanges(db, userId, id, (current) => ({
    ...changes,
    ...(current.contentType === 'note' ? { lastEdit: lastEditAfter(current, changes, updatedAt) } : {}),
    updatedAt,
  }));
}

/** Changes a document without counting as an edit: it keeps its `updatedAt`, so any edit made elsewhere wins a conflict with it. */
export function amendDocument(
  db: Database,
  userId: string,
  id: string,
  changes: Partial<ContentDocument>,
): ContentDocument {
  return writeChanges(db, userId, id, (current) => ({ ...changes, updatedAt: current.updatedAt }));
}

export function deleteDocument(db: Database, userId: string, id: string): void {
  updateDocument(db, userId, id, { _deleted: true });
}

// The deck's notes stay, with no deck, as on the web.
export function deleteDeck(db: Database, userId: string, deckId: string): void {
  deleteDocument(db, userId, deckId);
  for (const doc of documents(db, userId, eq(content.topicId, deckId))) {
    updateDocument(db, userId, doc.id, { topicId: null });
  }
}

function documents(db: Database, userId: string, ...conditions: SQL[]) {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), ...conditions))
    .all()
    .map((row) => row.document);
}

export function getDocument(db: Database, userId: string, id: string): ContentDocument | undefined {
  return documents(db, userId, eq(content.id, id))[0];
}

export function documentsToPush(db: Database, userId: string): ContentDocument[] {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.pendingPush, true)))
    .all()
    .map((row) => row.document);
}

export function removeUserData(db: Database, userId: string): void {
  db.transaction((tx) => {
    markUncleared(tx as unknown as Database);
    tx.delete(content).where(eq(content.userId, userId)).run();
    tx.delete(syncCheckpoints).where(eq(syncCheckpoints.userId, userId)).run();
    tx.delete(agentCheckpoints).where(eq(agentCheckpoints.userId, userId)).run();
    tx.delete(agentCheckpointWrites).where(eq(agentCheckpointWrites.userId, userId)).run();
  });
}

export function syncCheckpoint(db: Database, userId: string): Checkpoint | undefined {
  return db
    .select({ checkpoint: syncCheckpoints.checkpoint })
    .from(syncCheckpoints)
    .where(eq(syncCheckpoints.userId, userId))
    .get()?.checkpoint;
}

// A local edit the server hasn't seen stays for the next push when it is the later write; it takes the server's ETag.
function storeServerCopy(db: Database, userId: string, copy: ContentDocument) {
  const local = db
    .select({ document: content.document, pendingPush: content.pendingPush })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, copy.id)))
    .get();
  const server = { ...copy, userId };
  const doc = local?.pendingPush === true ? resolvedConflict(local.document, server) : server;
  const keepLocal = doc !== server;
  db.insert(content)
    .values(columnsOf(doc, keepLocal))
    .onConflictDoUpdate({ target: [content.userId, content.id], set: columnsOf(doc, keepLocal) })
    .run();
}

const isLiveNote = (doc: ContentDocument) => doc.contentType === 'note' && doc._deleted !== true;

const mergedAway = (doc: ContentDocument) => doc.contentType === 'note' && doc._deleted === true && typeof doc.mergedInto === 'string';

/** The merged note's deletion, which wins over another copy unless it has writing the merge didn't take. */
function mergeAgainstEdit(local: ContentDocument, server: ContentDocument): ContentDocument | undefined {
  const [away, live] = mergedAway(server) && isLiveNote(local) ? [server, local] : mergedAway(local) && isLiveNote(server) ? [local, server] : [];
  if (!away || !live) return undefined;
  return sameWriting(away, live) ? away : live;
}

/**
 * The copy a conflict keeps: the later write, with any merge only the other copy has. A deletion that hadn't seen a
 * merge into the note gives way to it.
 */
function resolvedConflict(local: ContentDocument, server: ContentDocument): ContentDocument {
  const localCopy = { ...local, serverEtag: server.serverEtag };
  const winner = mergeAgainstEdit(local, server) ?? laterWrite(local, server);
  const [later, earlier] = winner === local ? [localCopy, server] : [server, localCopy];
  const unseen = mergedNotes(earlier).filter(
    (merged) => !mergedNotes(later).some((each) => each.id === merged.id && sameWriting(each, merged)),
  );
  if (unseen.length === 0 || later.contentType !== 'note') return later;
  if (later._deleted === true) return earlier._deleted === true ? later : earlier;
  return { ...unseen.reduce((note, merged) => mergedNote(note, merged), later), updatedAt: Date.now() };
}

export function storePull(db: Database, userId: string, documents: ContentDocument[], checkpoint: Checkpoint): void {
  db.transaction((tx) => {
    for (const doc of documents) storeServerCopy(tx, userId, doc);
    tx.insert(syncCheckpoints)
      .values({ userId, checkpoint })
      .onConflictDoUpdate({ target: syncCheckpoints.userId, set: { checkpoint } })
      .run();
  });
}

/** Records a push's reply: the server's copy of each conflict, and the rest as pushed unless edited since. */
export function storePush(db: Database, userId: string, pushed: ContentDocument[], conflicts: ContentDocument[]): void {
  const conflicted = new Set(conflicts.map((doc) => doc.id));
  db.transaction((tx) => {
    for (const doc of conflicts) storeServerCopy(tx, userId, doc);
    for (const doc of pushed) {
      if (conflicted.has(doc.id)) continue;
      const current = stored(tx, userId, doc.id);
      if (current && JSON.stringify(current) === JSON.stringify(doc)) {
        tx.update(content)
          .set({ pendingPush: false })
          .where(and(eq(content.userId, userId), eq(content.id, doc.id)))
          .run();
      }
    }
  });
}

const isNote = [eq(content.contentType, 'note'), eq(content.archived, false)];

export function allNotes(db: Database, userId: string): ContentDocument[] {
  return documents(db, userId, ...isNote);
}

export function notesWithIds(db: Database, userId: string, ids: string[]): ContentDocument[] {
  return ids.length ? documents(db, userId, ...isNote, inArray(content.id, ids)) : [];
}

export function notesByDeck(db: Database, userId: string, deckId: string): ContentDocument[] {
  return documents(db, userId, ...isNote, eq(content.topicId, deckId));
}

const deck = alias(content, 'deck');

// An archived deck's notes are kept but don't come up for revision.
function notInArchivedDeck(db: Database) {
  return notExists(
    db
      .select({ id: deck.id })
      .from(deck)
      .where(
        and(
          eq(deck.userId, content.userId),
          eq(deck.id, content.topicId),
          eq(deck.contentType, 'deck'),
          eq(deck.archived, true),
          eq(deck.deleted, false),
        ),
      ),
  );
}

export function dueNotes(db: Database, userId: string, by: Date = new Date()): ContentDocument[] {
  return documents(db, userId, ...isNote, lte(content.nextReviewDate, by.toISOString()), notInArchivedDeck(db));
}

function dueWithin(db: Database, days: number, now: Date): SQL[] {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return [...isNote, lt(content.nextReviewDate, end.toISOString()), notInArchivedDeck(db)];
}

/** The notes due before the local day `days` after the one `now` falls on, overdue notes included. */
export function notesDueWithin(db: Database, userId: string, days: number, now: Date = new Date()): ContentDocument[] {
  return documents(db, userId, ...dueWithin(db, days, now));
}

/** The notes due by the end of the local day, which Home, Revise and the sidebar all count as due today. */
export function notesDueToday(db: Database, userId: string, now: Date = new Date()): ContentDocument[] {
  return notesDueWithin(db, userId, 1, now);
}

export type DeckCount = { deckId: string | null; count: number };

function countByDeck(db: Database, userId: string, conditions: SQL[]): DeckCount[] {
  return db
    .select({ deckId: content.topicId, count: count() })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), ...conditions))
    .groupBy(content.topicId)
    .all();
}

/** Counts notesDueToday's notes by the deck each names, without reading them. */
export function notesDueTodayByDeck(db: Database, userId: string, now: Date = new Date()): DeckCount[] {
  return countByDeck(db, userId, dueWithin(db, 1, now));
}

/** Counts allNotes' notes by the deck each names, without reading them. */
export function noteCountsByDeck(db: Database, userId: string): DeckCount[] {
  return countByDeck(db, userId, isNote);
}

// Among equal matches, the latest edited comes first.
const latestEdited = [desc(sql`json_extract(${content.document}, '$.updatedAt')`), asc(content.id)];

const noteText = [content.titleLower, content.contentLower, content.tagsLower];
const flashcardText = [content.frontLower, content.backLower];
const clozeText = [content.clozeLower];

/**
 * The notes that hold every word of the query, best matches first. A note is matched on its tags and its markdown, without the
 * editor's escapes, as the web's search does, and on its cards for the words the rest of it lacks: searchCards lists a card that holds every word.
 */
export function searchNotes(db: Database, userId: string, query: string): ContentDocument[] {
  const terms = searchTerms(query);
  if (!terms.phrase) return allNotes(db, userId);
  const withCards =
    terms.words.length > 1
      ? and(
          columnsHoldWords([...noteText, ...flashcardText, ...clozeText], terms),
          sql`${columnsHoldWords(flashcardText, terms)} is not true`,
          sql`${columnsHoldWords(clozeText, terms)} is not true`,
        )
      : undefined;
  return matching(db, userId, [...isNote, or(columnsHoldWords(noteText, terms), withCards)!], bestFirst(content.titleLower, noteText, terms));
}

function matching(db: Database, userId: string, conditions: SQL[], best: SQL[]) {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), ...conditions))
    .orderBy(...best, ...latestEdited)
    .all()
    .map((row) => row.document);
}

export type CardMatch = { note: ContentDocument; card: 'flashcard' | 'cloze' };

/** The flashcards and clozes that hold every word of the query, best matches first, each ranked by its own text. */
export function searchCards(db: Database, userId: string, query: string): CardMatch[] {
  const terms = searchTerms(query);
  if (!terms.phrase) return [];
  const text = (value: string | null) => searchText(value ?? '');
  return db
    .select({ note: content.document, front: content.frontLower, back: content.backLower, cloze: content.clozeLower })
    .from(content)
    .where(
      and(
        eq(content.userId, userId),
        eq(content.deleted, false),
        ...isNote,
        or(columnsHoldWords(flashcardText, terms), columnsHoldWords(clozeText, terms)),
      ),
    )
    .orderBy(...latestEdited)
    .all()
    .flatMap(({ note, front, back, cloze }) => [
      { note, card: 'flashcard' as const, rank: searchRank(text(front), text(back), terms) },
      { note, card: 'cloze' as const, rank: searchRank(text(cloze), '', terms) },
    ])
    .flatMap(({ rank, ...match }) => (rank === undefined ? [] : [{ match, rank }]))
    .sort((a, b) => b.rank - a.rank)
    .map(({ match }) => match);
}

/** Counts each deck's notes, as allNotes lists them. */
export function noteCounts(db: Database, userId: string, deckIds: string[]): Map<string, number> {
  if (deckIds.length === 0) return new Map();
  const rows = db
    .select({ deckId: content.topicId, notes: count() })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), ...isNote, inArray(content.topicId, deckIds)))
    .groupBy(content.topicId)
    .all();
  return new Map(rows.map((row) => [row.deckId!, row.notes]));
}

const isActiveDeck = [eq(content.contentType, 'deck'), eq(content.archived, false)];

export function searchDecks(db: Database, userId: string, query: string): ContentDocument[] {
  const terms = searchTerms(query);
  if (!terms.phrase) return [];
  const title = [content.titleLower];
  return matching(db, userId, [...isActiveDeck, columnsHoldWords(title, terms)], bestFirst(content.titleLower, title, terms));
}

export function decks(db: Database, userId: string): ContentDocument[] {
  return documents(db, userId, ...isActiveDeck);
}

export function archivedDecks(db: Database, userId: string): ContentDocument[] {
  return documents(db, userId, eq(content.contentType, 'deck'), eq(content.archived, true));
}

export function decksByTopic(db: Database, userId: string, topicId: string): ContentDocument[] {
  return documents(db, userId, eq(content.contentType, 'deck'), eq(content.topicId, topicId));
}

export function topics(db: Database, userId: string): ContentDocument[] {
  return documents(db, userId, eq(content.contentType, 'topic'));
}

/** Saves the review day `time` falls on, unless this phone already holds it. */
export function recordReviewDay(db: Database, userId: string, time: Date): void {
  const day = reviewDay(userId, time);
  if (!stored(db, userId, day.id)) createDocument(db, day);
}

/** Writes a document under its id, replacing the one this phone holds, deleted or not. */
export function putDocument(db: Database, doc: NewDocument): ContentDocument {
  if (!stored(db, doc.userId, doc.id)) return createDocument(db, doc);
  return updateDocument(db, doc.userId, doc.id, { ...doc, _deleted: false });
}

/**
 * Saves a copy of a document kept in another store as this phone's latest edit of it, in place of the one this phone
 * holds, deleted or not. The ETag is the held copy's, as the server last sent it here.
 */
export function replaceDocument(db: Database, userId: string, copy: ContentDocument): ContentDocument {
  const { serverEtag: _, ...fields } = copy;
  const held = stored(db, userId, copy.id);
  const replaced: ContentDocument = {
    ...fields,
    ...(typeof held?.serverEtag === 'string' ? { serverEtag: held.serverEtag } : {}),
    userId,
    createdAt: typeof copy.createdAt === 'number' ? copy.createdAt : Date.now(),
    updatedAt: Date.now(),
    _deleted: false,
  };
  db.insert(content)
    .values(columnsOf(replaced))
    .onConflictDoUpdate({ target: [content.userId, content.id], set: columnsOf(replaced) })
    .run();
  return replaced;
}

/** Saves a rating of a note: its next review, that day's review document and the review day, in one write. */
export function saveRating(
  db: Database,
  userId: string,
  noteId: string,
  rating: ReviewRating,
  exercise: Exercise,
  settings: SchedulingSettings,
  time: Date = new Date(),
): ContentDocument {
  return db.transaction((tx) => {
    const note = stored(tx, userId, noteId);
    if (!note) throw new Error(`No document ${noteId} for this user`);
    const reviewData = rateNote(note.reviewData, rating, settings, time);
    // Practice can rate a note taken out of revision, which stays out.
    const rated = updateDocument(tx, userId, noteId, { reviewData: isRevising(note) ? reviewData : withoutDueDate(reviewData) });
    putDocument(tx, reviewDocument(userId, noteId, rating, time, exercise));
    recordReviewDay(tx, userId, time);
    return rated;
  });
}

/** Every rating's review document, which records the note, its rating, the exercise asked and the local date it was saved on. */
export function reviews(db: Database, userId: string): SavedReview[] {
  return documents(db, userId, eq(content.contentType, reviewType)) as unknown as SavedReview[];
}

export function reviewDates(db: Database, userId: string): string[] {
  return documents(db, userId, eq(content.contentType, reviewDayType)).map((doc) => doc.date as string);
}

// The web must give a new settings document this id too, or an account can get two.
const settingsId = (userId: string) => `settings-${userId}`;

const createdAt = (doc: ContentDocument) => (typeof doc.createdAt === 'number' ? doc.createdAt : Infinity);

// The web has created settings documents with random ids, so an account can hold several.
export function settings(db: Database, userId: string): ContentDocument | undefined {
  const all = documents(db, userId, eq(content.contentType, 'settings'));
  return (
    all.find((doc) => doc.id === settingsId(userId)) ??
    all.sort((a, b) => createdAt(a) - createdAt(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]
  );
}

/** Changes only the given fields, as the settings document also holds the web's. */
export function changeSettings(db: Database, userId: string, changes: Record<string, unknown>): ContentDocument {
  const current = settings(db, userId);
  if (current) return updateDocument(db, userId, current.id, changes);
  const id = settingsId(userId);
  const deleted = stored(db, userId, id);
  if (!deleted) return createDocument(db, { ...changes, id, userId, contentType: 'settings' });
  // A deleted document still holds the id, but none of the settings it held.
  const removed = Object.fromEntries(Object.keys(deleted).map((field) => [field, undefined]));
  return updateDocument(db, userId, id, {
    ...removed,
    serverEtag: deleted.serverEtag,
    contentType: 'settings',
    ...changes,
    _deleted: false,
  });
}

// The web lists tags from archived notes too, so they can be managed.
export function tags(db: Database, userId: string): string[] {
  const tag = sql<string>`tag.value`;
  return db
    .selectDistinct({ tag })
    .from(content)
    .innerJoin(sql`json_each(${content.document}, '$.tags') as tag`, sql`tag.type = 'text'`)
    .where(
      and(
        eq(content.userId, userId),
        eq(content.deleted, false),
        eq(content.contentType, 'note'),
        eq(sql`json_type(${content.document}, '$.tags')`, 'array'),
      ),
    )
    .all()
    .map((row) => row.tag)
    .sort();
}

export type NoteFields = { title: string; content: string } & Record<string, unknown>;

export function createNote(db: Database, userId: string, id: string, fields: NoteFields): ContentDocument {
  return createDocument(db, { ...fields, id, userId, contentType: 'note', reviewData: initializeReviewData() });
}

// A card the form no longer has must leave the stored note too.
export function editNote(db: Database, userId: string, id: string, fields: NoteFields): ContentDocument {
  return updateDocument(db, userId, id, { flashcard: undefined, cloze: undefined, ...fields });
}

export function archiveNote(db: Database, userId: string, id: string): ContentDocument {
  return updateDocument(db, userId, id, { isArchived: true });
}

export function restoreNote(db: Database, userId: string, id: string): ContentDocument {
  return updateDocument(db, userId, id, { isArchived: false });
}

function withoutDueDate(reviewData: { nextReviewDate?: unknown } | null | undefined) {
  const { nextReviewDate: _, ...rest } = reviewData ?? {};
  return rest;
}

/** Takes a note out of revision by taking away its due date, and keeps the rest of its schedule. */
export function stopRevising(db: Database, userId: string, id: string): ContentDocument {
  const note = stored(db, userId, id);
  if (!note) throw new Error(`No document ${id} for this user`);
  return updateDocument(db, userId, id, { reviewData: withoutDueDate(note.reviewData) });
}

/** Puts a note back in revision, due from the start of the local day after `now`. */
export function resumeRevising(db: Database, userId: string, id: string, now: Date = new Date()): ContentDocument {
  const note = stored(db, userId, id);
  if (!note) throw new Error(`No document ${id} for this user`);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return updateDocument(db, userId, id, { reviewData: { ...note.reviewData, nextReviewDate: tomorrow.toISOString() } });
}

export function archivedNotes(db: Database, userId: string): ContentDocument[] {
  return documents(db, userId, eq(content.contentType, 'note'), eq(content.archived, true));
}

const isActivePage = [eq(content.contentType, 'page'), eq(content.archived, false)];

export function pages(db: Database, userId: string): ContentDocument[] {
  return documents(db, userId, ...isActivePage);
}

export type PageOutline = { id: string; title: unknown; parentId: unknown };

/** The pages `pages` lists, without their content. */
export function pageOutlines(db: Database, userId: string): PageOutline[] {
  return db
    .select({
      id: content.id,
      title: sql<unknown>`json_extract(${content.document}, '$.title')`,
      parentId: sql<unknown>`json_extract(${content.document}, '$.parentId')`,
    })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.deleted, false), ...isActivePage))
    .all();
}

export type SavedFromPage = { id: string; title: unknown; topicId: unknown; flashcard: unknown; cloze: unknown };

const field = (name: string) => sql<unknown>`json_extract(${content.document}, ${`$.${name}`})`;

/** The notes saved from a page that aren't archived. */
export function notesFromPage(db: Database, userId: string, pageId: string): SavedFromPage[] {
  return db
    .select({
      id: content.id,
      title: field('title'),
      topicId: content.topicId,
      flashcard: field('flashcard'),
      cloze: field('cloze'),
    })
    .from(content)
    .where(
      and(
        eq(content.userId, userId),
        eq(content.contentType, 'note'),
        eq(content.deleted, false),
        eq(content.archived, false),
        sql`json_extract(${content.document}, '$.referenceId') = ${pageId}`,
      ),
    )
    .all();
}
