import { stripNoteLinks, type ContentDocument } from '@memorylab/core';
import { allNotes, getDocument, notesByDeck, type Database } from '@memorylab/storage';

import { pageContentText, pagePlainText } from '../pages/pageContent';
import type { MaterialItem, MaterialKind, OtherNote, QuizMaterial, QuizScope } from './types';

/** A note or page as its open editor shows it, saved or not. */
export type Shown = { id: string; title: string; content: string };

const MAX_ITEMS = 12;
const MAX_OTHERS = 20;
const MAX_CHAT_QUESTIONS = 10;
const ITEM_LENGTH = 4000;
const OTHER_LENGTH = 500;

const LINK = /\[\[([^\]|]+)\|[^\]]+\]\]/g;

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const titled = (doc: ContentDocument, fallback: string) => text(doc.title).trim() || fallback;

const noteText = (doc: ContentDocument) => stripNoteLinks(text(doc.content)).trim();

const hasFlashcard = (doc: ContentDocument) => Boolean(doc.flashcard?.front || doc.flashcard?.back);

function noteItem(doc: ContentDocument): MaterialItem {
  return {
    id: doc.id,
    kind: 'note',
    title: titled(doc, 'Untitled note'),
    content: noteText(doc).slice(0, ITEM_LENGTH),
    hasFlashcard: hasFlashcard(doc),
  };
}

const isNote = (doc: ContentDocument | undefined): doc is ContentDocument =>
  doc?.contentType === 'note' && doc.isArchived !== true && doc._deleted !== true;

function withShown(doc: ContentDocument, shown: Shown | undefined): ContentDocument {
  return shown?.id === doc.id ? { ...doc, title: shown.title, content: shown.content } : doc;
}

function pageText(doc: ContentDocument, shown: Shown | undefined) {
  const content = shown?.id === doc.id ? shown.content : pageContentText(doc.content);
  return pagePlainText(content);
}

const notes = (count: number) => (count === 1 ? '1 note' : `${count} notes`);

// More questions than notes would ask the same thing twice.
const questionsFor = (items: number) => Math.min(6, Math.max(3, items * 2));

function sample<T>(items: T[], size: number): T[] {
  if (items.length <= size) return items;
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled.slice(0, size);
}

/** The user's other notes, those in the same decks first, that wrong options may be drawn from. */
function otherNotes(db: Database, userId: string, items: MaterialItem[], decks: (string | null)[]): OtherNote[] {
  const taken = new Set(items.map((item) => item.id));
  const everyone = allNotes(db, userId).filter((doc) => !taken.has(doc.id) && noteText(doc));
  const near = new Set(decks.filter((deck): deck is string => deck !== null));
  const ordered = [
    ...everyone.filter((doc) => near.has(doc.topicId as string)),
    ...everyone.filter((doc) => !near.has(doc.topicId as string)),
  ];
  return ordered
    .slice(0, MAX_OTHERS)
    .map((doc) => ({ id: doc.id, title: titled(doc, 'Untitled note'), content: noteText(doc).slice(0, OTHER_LENGTH) }));
}

function fromNotes(db: Database, userId: string, title: string, docs: ContentDocument[], count?: number): QuizMaterial | null {
  const items = docs.map(noteItem).filter((item) => item.content);
  if (!items.length) return null;
  return {
    title,
    from: `from ${notes(items.length)}`,
    count: count ?? questionsFor(items.length),
    items,
    others: otherNotes(
      db,
      userId,
      items,
      docs.map((doc) => (typeof doc.topicId === 'string' ? doc.topicId : null)),
    ),
  };
}

function linkedNotes(db: Database, userId: string, note: ContentDocument) {
  const ids = [...new Set([...text(note.content).matchAll(LINK)].map((match) => match[1]!))].filter((id) => id !== note.id);
  return ids.map((id) => getDocument(db, userId, id)).filter(isNote);
}

// A note named by an id that is gone stands for no other note, even one with its title.
function named(db: Database, userId: string, wanted: { id?: string; title: string }[]) {
  const everyone = allNotes(db, userId);
  const found = new Map<string, ContentDocument>();
  for (const note of wanted) {
    const byId = note.id ? getDocument(db, userId, note.id) : undefined;
    const doc = note.id
      ? isNote(byId)
        ? byId
        : undefined
      : everyone.find((candidate) => text(candidate.title).trim() === note.title.trim());
    if (doc) found.set(doc.id, doc);
  }
  return [...found.values()];
}

/** What a quiz on the scope covers, or null when it covers nothing to ask about. */
export function quizMaterial(db: Database, userId: string, scope: QuizScope, shown?: Shown): QuizMaterial | null {
  const asked = 'total' in scope && scope.total ? Math.min(Math.max(scope.total, 1), MAX_CHAT_QUESTIONS) : undefined;
  switch (scope.kind) {
    case 'note': {
      const doc = getDocument(db, userId, scope.noteId);
      if (!isNote(doc)) return null;
      const note = withShown(doc, shown);
      return fromNotes(db, userId, titled(note, 'Untitled note'), [note, ...linkedNotes(db, userId, note)], asked);
    }
    case 'deck': {
      const deck = getDocument(db, userId, scope.deckId);
      if (deck?.contentType !== 'deck') return null;
      const docs = notesByDeck(db, userId, scope.deckId).sort((a, b) => a.id.localeCompare(b.id));
      return fromNotes(db, userId, titled(deck, 'Untitled deck'), sample(docs, MAX_ITEMS), asked);
    }
    case 'notes': {
      return fromNotes(db, userId, scope.topic.trim() || 'Your notes', named(db, userId, scope.notes).slice(0, MAX_ITEMS), asked);
    }
    case 'page': {
      const page = getDocument(db, userId, scope.pageId);
      if (page?.contentType !== 'page' || page._deleted) return null;
      const content = pageText(page, shown).slice(0, ITEM_LENGTH);
      if (!content) return null;
      const title = (shown?.id === page.id ? shown.title : text(page.title)).trim() || 'Untitled page';
      const items: MaterialItem[] = [{ id: page.id, kind: 'page', title, content, hasFlashcard: false }];
      return { title, from: 'from the page', count: asked ?? 4, items, others: otherNotes(db, userId, items, []) };
    }
    case 'selection': {
      const content = scope.text.trim().slice(0, ITEM_LENGTH);
      if (!content) return null;
      const source = scope.sourceId ? getDocument(db, userId, scope.sourceId) : undefined;
      const isPage = source?.contentType === 'page' && source._deleted !== true;
      const kind: MaterialKind = isNote(source) ? 'note' : isPage ? 'page' : 'selection';
      const title = source && kind !== 'selection' ? titled(withShown(source, shown), 'Your selection') : 'Your selection';
      const item: MaterialItem = {
        id: source && kind !== 'selection' ? source.id : 'selection',
        kind,
        title,
        content,
        hasFlashcard: kind === 'note' && hasFlashcard(source!),
      };
      const decks = kind === 'note' && typeof source!.topicId === 'string' ? [source!.topicId] : [];
      return { title, from: 'from your selection', count: 3, items: [item], others: otherNotes(db, userId, [item], decks) };
    }
  }
}
