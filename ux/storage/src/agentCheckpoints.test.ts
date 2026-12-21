import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  agentCheckpoint,
  agentCheckpointWrites,
  deleteAgentThread,
  saveAgentCheckpoint,
  saveAgentCheckpointWrites,
  saveThreadCheckpoint,
} from './agentCheckpoints';
import { createDocument, documentsToPush, getDocument, removeUserData, storePush } from './content';
import type { Database } from './database';
import { syncContent } from './sync';
import { contentServer, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';

const alice = 'alice';
const bob = 'bob';

let db: Database;
let server: ContentServer;
let opened = 0;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-03-01T09:00:00.000Z'), shouldAdvanceTime: true });
  db = await openDatabase(`agent-${++opened}.db`);
  server = contentServer(alice);
});

afterEach(() => {
  vi.useRealTimers();
});

const checkpoint = (threadId: string, namespace: string, checkpointId = 'cp-1') => ({
  threadId,
  namespace,
  checkpointId,
  checkpoint: `{"type":"json","data":[1,2,3]}`,
  metadata: `{"type":"json","data":[4]}`,
});

const write = (threadId: string, checkpointId: string, taskId: string, idx: number, value = '[1]') => ({
  threadId,
  checkpointId,
  taskId,
  idx,
  channel: 'messages',
  type: 'json',
  value,
});

function thread(userId: string, id: string) {
  return createDocument(db, { id, userId, contentType: 'thread', name: 'Chat', topicId: '' });
}

test("a subgraph checkpoint comes back for its thread and namespace, and replaces that namespace's last one", () => {
  saveAgentCheckpoint(db, alice, checkpoint('t1', 'quiz:1', 'cp-1'));
  saveAgentCheckpoint(db, alice, checkpoint('t1', 'quiz:1', 'cp-2'));
  saveAgentCheckpoint(db, alice, checkpoint('t1', 'other:1', 'cp-3'));

  expect(agentCheckpoint(db, alice, 't1', 'quiz:1')).toEqual(checkpoint('t1', 'quiz:1', 'cp-2'));
  expect(agentCheckpoint(db, alice, 't1', 'other:1')?.checkpointId).toBe('cp-3');
  expect(agentCheckpoint(db, alice, 't2', 'quiz:1')).toBeUndefined();
});

test("a checkpoint's pending writes come back in order, and a write saved again replaces the first", () => {
  saveAgentCheckpointWrites(db, alice, [write('t1', 'cp-1', 'task', 1), write('t1', 'cp-1', 'task', 0)]);
  saveAgentCheckpointWrites(db, alice, [write('t1', 'cp-1', 'task', 1, '[2]'), write('t1', 'cp-2', 'task', 0)]);

  expect(agentCheckpointWrites(db, alice, 't1', 'cp-1')).toEqual([
    write('t1', 'cp-1', 'task', 0),
    write('t1', 'cp-1', 'task', 1, '[2]'),
  ]);
});

test("no user reads another user's checkpoints or pending writes", () => {
  saveAgentCheckpoint(db, alice, checkpoint('t1', 'quiz:1'));
  saveAgentCheckpointWrites(db, alice, [write('t1', 'cp-1', 'task', 0)]);

  expect(agentCheckpoint(db, bob, 't1', 'quiz:1')).toBeUndefined();
  expect(agentCheckpointWrites(db, bob, 't1', 'cp-1')).toEqual([]);
});

test("deleting a thread's agent state removes its checkpoints and pending writes, and no other thread's", () => {
  saveAgentCheckpoint(db, alice, checkpoint('t1', 'quiz:1'));
  saveAgentCheckpoint(db, alice, checkpoint('t2', 'quiz:1'));
  saveAgentCheckpointWrites(db, alice, [write('t1', 'cp-1', 'task', 0), write('t2', 'cp-1', 'task', 0)]);

  deleteAgentThread(db, alice, 't1');

  expect(agentCheckpoint(db, alice, 't1', 'quiz:1')).toBeUndefined();
  expect(agentCheckpointWrites(db, alice, 't1', 'cp-1')).toEqual([]);
  expect(agentCheckpoint(db, alice, 't2', 'quiz:1')).toBeDefined();
  expect(agentCheckpointWrites(db, alice, 't2', 'cp-1')).toHaveLength(1);
});

test("signing out removes the user's checkpoints and pending writes, and no other user's", () => {
  saveAgentCheckpoint(db, alice, checkpoint('t1', 'quiz:1'));
  saveAgentCheckpoint(db, bob, checkpoint('t1', 'quiz:1'));
  saveAgentCheckpointWrites(db, alice, [write('t1', 'cp-1', 'task', 0)]);
  saveAgentCheckpointWrites(db, bob, [write('t1', 'cp-1', 'task', 0)]);

  removeUserData(db, alice);

  expect(agentCheckpoint(db, alice, 't1', 'quiz:1')).toBeUndefined();
  expect(agentCheckpointWrites(db, alice, 't1', 'cp-1')).toEqual([]);
  expect(agentCheckpoint(db, bob, 't1', 'quiz:1')).toBeDefined();
  expect(agentCheckpointWrites(db, bob, 't1', 'cp-1')).toHaveLength(1);
});

test('a sync pushes no checkpoint or pending write, only content', async () => {
  // An account the server already holds, so its first sync saves no AI mode.
  server.save({ id: 'older-note', title: 'Older' });
  saveAgentCheckpoint(db, alice, checkpoint('t1', 'quiz:1'));
  saveAgentCheckpointWrites(db, alice, [write('t1', 'cp-1', 'task', 0)]);

  await syncContent(db, alice, serverRequest(() => server));

  expect(documentsToPush(db, alice)).toEqual([]);
  expect(server.pushes.flat()).toEqual([]);
});

test("a thread's own checkpoint is saved on its document, which the next sync pushes", async () => {
  thread(alice, 't1');
  storePush(db, alice, documentsToPush(db, alice), []);
  vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));

  saveThreadCheckpoint(db, alice, 't1', { checkpointId: 'cp-1', checkpoint: '{"a":1}', checkpointMetadata: '{"b":2}' });

  const saved = getDocument(db, alice, 't1');
  expect(saved).toMatchObject({
    contentType: 'thread',
    name: 'Chat',
    checkpointId: 'cp-1',
    checkpoint: '{"a":1}',
    checkpointMetadata: '{"b":2}',
    updatedAt: Date.parse('2026-03-01T10:00:00.000Z'),
  });
  await syncContent(db, alice, serverRequest(() => server));
  expect(server.get('t1')).toMatchObject({ checkpointId: 'cp-1', checkpoint: '{"a":1}' });
});

test("saving a thread checkpoint refuses a document that isn't the user's thread", () => {
  thread(bob, 't1');
  createDocument(db, { id: 'n1', userId: alice, contentType: 'note', title: 'Note' });

  const save = (id: string) => () =>
    saveThreadCheckpoint(db, alice, id, { checkpointId: 'cp-1', checkpoint: '{}', checkpointMetadata: '{}' });

  expect(save('t1')).toThrow('Thread t1 not found');
  expect(save('n1')).toThrow('Thread n1 not found');
  expect(getDocument(db, alice, 'n1')?.checkpoint).toBeUndefined();
});
