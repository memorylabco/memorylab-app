import { createDocument, openDatabase, type Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import Sqlite from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { afterEach, beforeEach, vi } from 'vitest';

import { createStudyAgent, type StudyAgent } from '../agent';
import { aiClient } from '../ai';
import type { AgentContext } from '../context';
import { databaseStorage, type AgentStorage } from '../storage';
import { agentTools } from '../tools';
import { fakeAiEndpoint, type AiReply } from './fakeAiEndpoint';
import { fakeRelatedEndpoint } from './fakeRelatedEndpoint';

export const API = 'https://api.test/api';

export let ai: ReturnType<typeof fakeAiEndpoint>;
export let related: ReturnType<typeof fakeRelatedEndpoint>;
export let db: Database;
export let storage: AgentStorage;
export let userId: string | null;
export let context: AgentContext;
export let agent: StudyAgent;

export const reply = (path: string, next: AiReply) => ai.reply(path, next);

export const newUser = () => `agent-${crypto.randomUUID()}`;

export function signIn(id: string | null) {
  userId = id;
}

/** Gives each test its own database, signed-in user, fake AI and related notes endpoints, and agent. */
export function useAgentHarness() {
  beforeEach(() => {
    db = openDatabase(drizzle(new Sqlite(':memory:'), { schema }) as unknown as Database);
    storage = databaseStorage(db);
    signIn(newUser());
    ai = fakeAiEndpoint(API, 'test-token');
    related = fakeRelatedEndpoint();
    const send = (path: string, init: RequestInit) =>
      path === '/notes/related'
        ? related.fetch(init)
        : ai.fetch(`${API}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), 'X-USER-AUTH': 'test-token' } });
    context = { storage, userId: () => userId, ai: aiClient(send), api: send };
    agent = createStudyAgent(context);
  });

  afterEach(() => {
    vi.useRealTimers();
  });
}

export const tool = (name: string) => {
  const found = agentTools(context).find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No tool ${name}`);
  return found.run;
};

export const invoke = (name: string, args: Record<string, unknown>) => tool(name).invoke(args) as Promise<string>;

/** A document as stored, whoever owns it and even once deleted. */
export function stored(id: string) {
  return db.select({ document: schema.content.document }).from(schema.content).where(eq(schema.content.id, id)).get()
    ?.document;
}

export function seed(fields: Record<string, unknown> & { contentType: string }) {
  const id = (fields.id as string | undefined) ?? crypto.randomUUID();
  createDocument(db, { userId: userId!, ...fields, id });
  return id;
}

export const seedNote = (fields: Record<string, unknown> = {}) =>
  seed({ contentType: 'note', title: 'Seeded', content: 'Seeded content.', tags: [], topicId: null, isArchived: false, ...fields });

export const seedDeck = (title: string, fields: Record<string, unknown> = {}) => seed({ contentType: 'deck', title, ...fields });

export function seedNoteOfAnotherUser() {
  const id = seedNote({ title: 'Theirs', content: 'Their content.' });
  signIn(newUser());
  return id;
}

export function seedDeckOfAnotherUser() {
  const id = seedDeck('Their deck');
  signIn(newUser());
  return id;
}

export const startThread = () => agent.createThread('Chat');
