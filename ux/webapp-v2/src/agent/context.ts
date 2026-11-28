import type { Storage } from '../storage/storage';
import type { Ai } from './ai';

/** The storage calls the agent makes, which the worker runs by name. */
export type AgentStorage = Pick<Storage, 'read' | 'write'>;

export type AgentContext = {
  storage: AgentStorage;
  /** The signed-in user's id, or null once they have signed out. */
  userId(): string | null;
  ai: Ai;
};

export class NoteNotFoundError extends Error {
  constructor(id: string) {
    super(`Note not found: id="${id}"`);
    this.name = 'NoteNotFoundError';
  }
}

export class NotADeckError extends Error {
  constructor(id: string) {
    super(`Not a deck: id="${id}". Notes can only go in decks — pages and topics are not valid targets.`);
    this.name = 'NotADeckError';
  }
}

export class NotATopicError extends Error {
  constructor(id: string) {
    super(`Not a topic: id="${id}". Decks can only go in topics.`);
    this.name = 'NotATopicError';
  }
}

export function signedInUser(context: AgentContext): string {
  const userId = context.userId();
  if (!userId) throw new Error('No one is signed in');
  return userId;
}

/** The signed-in user's document of this type, or undefined. */
export async function ownDocument(context: AgentContext, id: string, contentType?: string) {
  const userId = context.userId();
  if (!userId) return undefined;
  const doc = await context.storage.read('getDocument', userId, id);
  return doc && (!contentType || doc.contentType === contentType) ? doc : undefined;
}
