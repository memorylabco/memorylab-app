import type { ContentDocument } from './contentDocument';
import { fold } from './fold';

export const connectionType = 'connection';

/** Each reads from the `from` note to the `to` note, as in "the forgetting curve causes spaced repetition". */
export const CONNECTION_RELATIONS = ['prerequisite', 'exampleOf', 'partOf', 'causes', 'contrastsWith', 'sameIdea'] as const;

export type ConnectionRelation = (typeof CONNECTION_RELATIONS)[number];

/**
 * A removed connection is kept, so AI never proposes its pair again. A `toMerge` connection offers to merge its `from`
 * note into its `to` note, which it repeats.
 */
export type ConnectionState = 'applied' | 'toCheck' | 'outdated' | 'removed' | 'toMerge';

export type Connection = Pick<ContentDocument, 'id' | 'userId' | 'contentType'> & {
  fromNoteId: string;
  toNoteId: string;
  relation: ConnectionRelation | null;
  reason: string | null;
  /** Asks for the `from` note, with the `to` note as its cue. */
  fromQuestion: string | null;
  /** Asks for the `to` note, with the `from` note as its cue. */
  toQuestion: string | null;
  madeBy: 'person' | 'ai';
  model: string | null;
  /** From 0 to 1. */
  confidence: number | null;
  state: ConnectionState;
};

export type SavedConnection = Connection & Pick<ContentDocument, 'createdAt' | 'updatedAt' | '_deleted'>;

export type ConnectionFields = Pick<Connection, 'fromNoteId' | 'toNoteId'> &
  Partial<Omit<Connection, 'id' | 'userId' | 'contentType' | 'fromNoteId' | 'toNoteId'>>;

/** The same whichever way round the notes come, so every device and AI gives a pair the one connection. */
export function connectionId(noteId: string, otherNoteId: string): string {
  const [first, second] = [noteId, otherNoteId].sort();
  // Note ids can hold dashes, so the first one's length says where it ends.
  return `${connectionType}-${first!.length}-${first}-${second}`;
}

/** The capture a note came from: its reference, which the notes of one capture share, or a Quick add note itself. */
export function sourceOf(note: { id: string; referenceId?: unknown }): string {
  return typeof note.referenceId === 'string' && note.referenceId ? note.referenceId : note.id;
}

/** The connection between two notes, as a person makes it unless the fields say otherwise. */
export function connection(userId: string, fields: ConnectionFields): Connection {
  if (fields.fromNoteId === fields.toNoteId) throw new Error('A note cannot be connected to itself');
  return {
    id: connectionId(fields.fromNoteId, fields.toNoteId),
    userId,
    contentType: connectionType,
    fromNoteId: fields.fromNoteId,
    toNoteId: fields.toNoteId,
    relation: fields.relation ?? null,
    reason: fields.reason ?? null,
    fromQuestion: fields.fromQuestion ?? null,
    toQuestion: fields.toQuestion ?? null,
    madeBy: fields.madeBy ?? 'person',
    model: fields.model ?? null,
    confidence: fields.confidence ?? null,
    state: fields.state ?? 'applied',
  };
}

/** Each relation's name, as a connection's type is shown. */
export const RELATION_NAMES: Record<ConnectionRelation, string> = {
  prerequisite: 'Prerequisite',
  exampleOf: 'Example of',
  partOf: 'Part of',
  causes: 'Causes',
  contrastsWith: 'Contrasts with',
  sameIdea: 'Same idea',
};

const phrases: Record<ConnectionRelation, string> = {
  prerequisite: 'is a prerequisite for',
  exampleOf: 'is an example of',
  partOf: 'is part of',
  causes: 'causes',
  contrastsWith: 'contrasts with',
  sameIdea: 'is the same idea as',
};

/** The connection as a sentence between its notes' titles, as in "Krebs cycle is part of Cellular respiration". */
export function connectionSentence(from: string, relation: ConnectionRelation | null, to: string): string {
  return `${from} ${relation ? phrases[relation] : 'is connected to'} ${to}`;
}

// Each asks for one end with the other's title as the cue: `forTo` when the due note is the `to` end.
const wordings: Record<ConnectionRelation, { forTo: (cue: string) => string; forFrom: (cue: string) => string }> = {
  prerequisite: { forTo: (cue) => `What builds on ${cue}?`, forFrom: (cue) => `What do you need to know before ${cue}?` },
  exampleOf: { forTo: (cue) => `What is ${cue} an example of?`, forFrom: (cue) => `What is an example of ${cue}?` },
  partOf: { forTo: (cue) => `What is ${cue} part of?`, forFrom: (cue) => `What is part of ${cue}?` },
  causes: { forTo: (cue) => `What does ${cue} lead to?`, forFrom: (cue) => `What leads to ${cue}?` },
  contrastsWith: { forTo: (cue) => `What contrasts with ${cue}?`, forFrom: (cue) => `What contrasts with ${cue}?` },
  sameIdea: { forTo: (cue) => `What is the same idea as ${cue}?`, forFrom: (cue) => `What is the same idea as ${cue}?` },
};

/**
 * The question for the connection's end that is the due note, with the other end, the neighbour, as its cue. A
 * connection without one gets a wording for its type and direction.
 */
export function relateQuestion(connection: Connection, dueNoteId: string, neighbourTitle: string): string {
  const dueIsTo = connection.toNoteId === dueNoteId;
  const question = (dueIsTo ? connection.toQuestion : connection.fromQuestion)?.trim();
  if (question) return question;
  if (!connection.relation) return `What connects to ${neighbourTitle}?`;
  const wording = wordings[connection.relation];
  return dueIsTo ? wording.forTo(neighbourTitle) : wording.forFrom(neighbourTitle);
}

/** Whether the question holds the title as whole words, whatever their case and accents. */
export function namesTitle(question: string, title: string): boolean {
  const [text, wanted] = [fold(question), fold(title.trim())];
  if (!wanted) return false;
  const inWord = (character: string | undefined) => !!character && /[\p{L}\p{N}]/u.test(character);
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
    if (!inWord(text[at - 1]) && !inWord(text[at + wanted.length])) return true;
  }
  return false;
}
