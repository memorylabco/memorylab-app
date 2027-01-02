import { schedulingSettings, type ContentDocument } from '@memorylab/core';
import {
  amendDocument,
  createDocument,
  createNote,
  documentsToPush,
  getDocument,
  openDatabase,
  saveConnection,
  saveRating,
  updateDocument,
  type Database,
} from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import Sqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { connections, decks, notes, pages, topics } from './library';

const day = 86_400_000;
const asRating = { Again: 'Hard', Hard: 'Hard', Good: 'Easy', Easy: 'Easy' } as const;

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

function pageContent(blocks: (typeof pages)[number]['blocks']) {
  const content: { type: string; attrs?: unknown; content: unknown[] }[] = [];
  for (const [kind, text] of blocks) {
    const last = content.at(-1);
    if (kind === 'h2') content.push({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });
    else if (kind === 'p') content.push(paragraph(text));
    else if (last?.type === 'bulletList') last.content.push({ type: 'listItem', content: [paragraph(text)] });
    else content.push({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text)] }] });
  }
  return { type: 'doc', content };
}

/** The example library as the apps' storage holds it, with its past reviews, for the captures to open the apps on. */
export function libraryDocuments(userId: string): ContentDocument[] {
  const db = openDatabase(drizzle(new Sqlite(':memory:'), { schema }) as unknown as Database);
  const start = Date.now();
  const realNow = Date.now;
  let clock = start;
  // Storage dates each write from Date.now, so the clock moves to when the write is said to have happened.
  Date.now = () => clock;
  const at = (daysAgo: number, hour: number, minute = 0) => Math.min(new Date(start - daysAgo * day).setHours(hour, minute, 0, 0), start - 60_000);
  try {
    clock = at(65, 9);
    for (const topic of topics) createDocument(db, { id: topic.id, userId, contentType: 'topic', title: topic.title });
    for (const deck of decks) {
      clock = at(deck.created, 8);
      createDocument(db, { id: deck.id, userId, contentType: 'deck', title: deck.title, topicId: deck.topicId, customization: { color: deck.color } });
    }
    for (const page of pages) {
      clock = at(page.created, 19, 30);
      createDocument(db, { id: page.id, userId, contentType: 'page', title: page.title, parentId: page.parentId, content: pageContent(page.blocks) });
    }
    for (const [index, note] of notes.entries()) {
      clock = at(note.created, note.page ? 20 : 12, index % 50);
      createNote(db, userId, note.id, {
        title: note.title,
        content: note.content,
        tags: note.tags ?? [],
        topicId: note.deck,
        ...(note.page ? { referenceId: note.page } : {}),
        ...(note.flashcard ? { flashcard: note.flashcard } : {}),
        ...(note.cloze ? { cloze: note.cloze } : {}),
      });
      for (const [daysAgo, rating, kind] of note.history ?? []) {
        clock = at(daysAgo, 8, index % 50);
        saveRating(db, userId, note.id, asRating[rating], { kind }, schedulingSettings(), new Date(clock));
      }
    }
    for (const each of connections) {
      clock = at(each.created, 21);
      saveConnection(db, userId, {
        fromNoteId: each.from,
        toNoteId: each.to,
        relation: each.relation,
        reason: each.reason,
        fromQuestion: each.fromQuestion,
        toQuestion: each.toQuestion,
        madeBy: each.by,
        model: each.by === 'ai' ? 'gpt-5-mini' : null,
        confidence: each.by === 'ai' ? (each.confidence ?? 0.9) : null,
        state: each.state ?? 'applied',
      });
    }
    // Due dates are set, not left to the schedule, so the same notes are due whenever the captures run.
    clock = start - 60_000;
    for (const [index, note] of notes.entries()) {
      const next = note.due ? start - (1 + (index % 3)) * day : start + (2 + (index % 19)) * day;
      amendDocument(db, userId, note.id, {
        reviewData: { ...getDocument(db, userId, note.id)!.reviewData, nextReviewDate: new Date(next).toISOString() },
      });
      if (note.archived) updateDocument(db, userId, note.id, { isArchived: true });
    }
    return documentsToPush(db, userId);
  } finally {
    Date.now = realNow;
  }
}
