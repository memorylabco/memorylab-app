import type { ContentDocument } from './contentDocument';

export const connectionType = 'connection';

/** Each reads from the `from` note to the `to` note, as in "the forgetting curve causes spaced repetition". */
export const CONNECTION_RELATIONS = ['prerequisite', 'exampleOf', 'partOf', 'causes', 'contrastsWith', 'sameIdea'] as const;

export type ConnectionRelation = (typeof CONNECTION_RELATIONS)[number];

/** A removed connection is kept, so AI never proposes its pair again. */
export type ConnectionState = 'applied' | 'toCheck' | 'outdated' | 'removed';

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
  prerequisite: 'is a prerequisite of',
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

/** The question for the connection's end that is the due note, with the other end, the neighbour, as its cue. */
export function relateQuestion(connection: Connection, dueNoteId: string, neighbourTitle: string): string {
  return '';
}
