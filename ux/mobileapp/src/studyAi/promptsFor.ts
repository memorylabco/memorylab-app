import type { QuizScope } from '@memorylab/agent/quiz';
import type { OpenDocument } from '@memorylab/agent/screenContext';
import { byDueDate, editedAtOf, hardReviews, stripNoteLinks, type ContentDocument } from '@memorylab/core';
import { allNotes, decks, listedConnections, notesDueToday, reviews, type Database } from '@memorylab/storage';

import { hardSessions } from '@/home/home';
import { notesToPractise } from '@/revise/revision';

/** Something to ask as Study AI opens, in parts, so a long name can be cut without the words around it. */
export type Prompt = {
  does: 'quiz' | 'explain' | 'ask' | 'add';
  before: string;
  name?: string;
  after?: string;
  /** The quiz it opens, rather than being sent. */
  quiz?: QuizScope;
  /** The note it names, sent with it. */
  about?: OpenDocument;
  /** Starts a message for the user to finish, rather than being sent. */
  starts?: string;
};

export const promptText = ({ before, name = '', after = '' }: Prompt) => before + name + after;

const addANote: Prompt = { does: 'add', before: 'Add a note about…', starts: 'Add a note about ' };

const EXAMPLES: Prompt[] = [
  { does: 'explain', before: 'Explain compound interest simply' },
  { does: 'ask', before: 'How do I remember what I read?' },
  { does: 'add', before: 'Add the word ubiquitous' },
  addANote,
];

const nameOf = (doc: ContentDocument) => String(doc.title ?? '').trim().replace(/\s+/g, ' ');

const about = (note: ContentDocument): OpenDocument => ({ contentType: 'note', id: note.id });

/** The deck with the most notes due, or else the one whose notes were last edited or revised, of those a quiz can ask about. */
function deckToQuiz(db: Database, userId: string, notes: ContentDocument[], due: ContentDocument[]): ContentDocument | undefined {
  const asksAbout = notes.filter((note) => stripNoteLinks(String(note.content ?? '')).trim());
  const used = new Map<unknown, number>();
  for (const { topicId, updatedAt } of asksAbout) used.set(topicId, Math.max(used.get(topicId) ?? 0, updatedAt));
  const dueIn = new Map<unknown, number>();
  for (const { topicId } of due) dueIn.set(topicId, (dueIn.get(topicId) ?? 0) + 1);
  return decks(db, userId)
    .filter((deck) => used.has(deck.id) && nameOf(deck))
    .sort((a, b) => (dueIn.get(b.id) ?? 0) - (dueIn.get(a.id) ?? 0) || used.get(b.id)! - used.get(a.id)!)[0];
}

/** The note last found hard, or else the one due longest. */
function noteToExplain(db: Database, userId: string, due: ContentDocument[]): ContentDocument | undefined {
  const hard = hardReviews(reviews(db, userId), hardSessions).map((review) => review.noteId);
  return [...notesToPractise(db, userId, hard), ...[...due].sort(byDueDate)].find(nameOf);
}

function ownPrompts(db: Database, userId: string): Prompt[] {
  const notes = allNotes(db, userId);
  const due = notesDueToday(db, userId);
  const prompts: Prompt[] = [];

  const deck = deckToQuiz(db, userId, notes, due);
  if (deck) prompts.push({ does: 'quiz', before: 'Quiz me on ', name: nameOf(deck), quiz: { kind: 'deck', deckId: deck.id } });

  const hard = noteToExplain(db, userId, due);
  if (hard) prompts.push({ does: 'explain', before: 'Explain ', name: nameOf(hard), after: ' simply', about: about(hard) });

  const edited = notes.filter((note) => note.id !== hard?.id && nameOf(note)).sort((a, b) => editedAtOf(b) - editedAtOf(a))[0];
  if (edited) {
    prompts.push(
      listedConnections(db, userId, edited.id).length
        ? { does: 'ask', before: 'What connects to ', name: nameOf(edited), after: '?', about: about(edited) }
        : { does: 'ask', before: 'Sum up my notes on ', name: nameOf(edited) },
    );
  }
  return prompts;
}

function promptsOver(db: Database, userId: string, { contentType, id }: OpenDocument): Prompt[] {
  switch (contentType) {
    case 'note':
      return [
        { does: 'explain', before: 'Explain this note' },
        // Study AI says nothing relates to a note without connections while the server's search by meaning is off.
        listedConnections(db, userId, id).length
          ? { does: 'ask', before: 'Which of my notes relate to this one?' }
          : { does: 'ask', before: 'What else do my notes say about this?' },
      ];
    case 'deck':
      return [
        { does: 'explain', before: 'What are the main ideas in this deck?' },
        { does: 'ask', before: 'What is this deck missing?' },
      ];
    case 'page':
      return [
        { does: 'explain', before: 'Explain this page' },
        { does: 'ask', before: 'What do my notes say about this?' },
      ];
  }
}

/** What Study AI offers as it opens: about the document it is `over`, or the user's own notes, or examples until they have any. */
export function promptsFor(db: Database, userId: string, over: OpenDocument | null): Prompt[] {
  if (over) return promptsOver(db, userId, over);
  const own = ownPrompts(db, userId);
  return own.length ? [...own, addANote] : EXAMPLES;
}
