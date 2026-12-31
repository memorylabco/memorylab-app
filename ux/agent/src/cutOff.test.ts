// @vitest-environment node
import { getDocument } from '@memorylab/storage';
import { describe, expect, it } from 'vitest';

import { createStudyAgent } from './agent';
import type { AppliedBatch } from './changes';
import type { AgentStorage } from './storage';
import { streamReply } from './test/fakeAiEndpoint';
import { agent, ai, context, db, reply, seedNote, startThread, storage, stored, useAgentHarness, userId } from './test/harness';
import type { InterruptPayload } from './types';

useAgentHarness();

const STREAM = '/ai/completion/stream';
const calls = (...list: [string, Record<string, unknown>][]) =>
  streamReply({ toolCalls: list.map(([name, args], i) => ({ id: `call_${i + 1}`, name, arguments: JSON.stringify(args) })) });

const spindles = ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }] as [string, Record<string, unknown>];
const made = async () => (await storage.read('allNotes', userId!)).filter((note) => note.title === 'Spindles');
const told = () => ai.sent.at(-1)!.body.messages.filter((message) => message.role === 'tool').map((message) => message.content!);

/** The storage of a page that closes at a write, once it's made or just before, and makes none after. */
function closing(when: 'before' | 'after', at: (name: string, args: unknown[]) => boolean): AgentStorage {
  let closed = false;
  return {
    read: storage.read,
    write: (async (name: string, ...args: unknown[]) => {
      const last = !closed && at(name, args);
      if (closed || (last && when === 'before')) {
        closed = true;
        throw new Error('The page closed');
      }
      const result = await (storage.write as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
      closed = last;
      return result;
    }) as AgentStorage['write'],
  };
}

const savesChanges = (name: string) => name.startsWith('applyStudyAi');

/** Approves the changes on a page that closes as it saves them, and gives the thread they're in. */
async function cutOff(when: 'before' | 'after', changes = [spindles], approve = changes.map(() => true)) {
  const page = createStudyAgent({ ...context, storage: closing(when, savesChanges) });
  const threadId = await startThread();
  reply(STREAM, calls(...changes));
  let review: InterruptPayload | undefined;
  await page.sendMessage('Change my notes', threadId, { onInterrupt: (payload) => (review = payload) });
  if (review?.type !== 'operation-review') throw new Error('Expected a review');
  const [first, ...later] = review.plans!.map((plan, i) => ({ approvedActions: approve[i] ? plan.actions : [] }));
  await page.resume(threadId, { ...first!, later }).catch(() => {});
  return threadId;
}

describe('a page closed once approved changes are saved, before the thread has them', () => {
  it('leaves them made once after the next message, which tells the model they were', async () => {
    const threadId = await cutOff('after');
    expect(await made()).toHaveLength(1);
    reply(STREAM, streamReply({ content: 'Spindles are short.' }));

    expect(await agent.sendMessage('How long are they?', threadId)).toBe('Spindles are short.');

    expect(await made()).toHaveLength(1);
    expect(told()).toHaveLength(1);
    expect(JSON.parse(told()[0]!)).toMatchObject({ id: (await made())[0]!.id, title: 'Spindles' });
    expect(ai.sent.at(-1)!.body.messages.at(-1)).toEqual({ role: 'user', content: 'How long are they?' });
  });

  it('leaves them made once when the answer is asked for again, with Undo', async () => {
    const threadId = await cutOff('after');
    const [note] = await made();
    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: true, applied: { changes: [{ id: note!.id, before: null }] } });
    reply(STREAM, streamReply({ content: 'Added.' }));

    expect(await agent.retry(threadId)).toBe('Added.');

    expect(await made()).toHaveLength(1);
    expect(JSON.parse(told()[0]!)).toMatchObject({ title: 'Spindles' });
    expect(await agent.unanswered(threadId)).toBeUndefined();
  });

  it('shows in the thread what was applied and what was declined, as if it had not closed', async () => {
    const id = seedNote({ title: 'Sleep' });
    const threadId = await cutOff('after', [spindles, ['delete_note', { id }]], [true, false]);

    await agent.unanswered(threadId);

    const results = (await agent.threadHistory(threadId)).filter((message) => message.role === 'operation-result');
    expect(results).toMatchObject([{ approved: true, batch: expect.any(String) }, { approved: false }]);
    expect(stored(id)).toMatchObject({ _deleted: false });
  });

  it('leaves them made once, and told as made, when a quiz is saved in the thread first', async () => {
    const threadId = await cutOff('after');

    await agent.recordQuiz(threadId, { id: 'quiz-1', title: 'Sleep', scope: { kind: 'deck', deckId: 'rest' }, mode: 'mixed', questions: [] });
    reply(STREAM, streamReply({ content: 'Short.' }));
    await agent.sendMessage('How long are they?', threadId);

    expect(await made()).toHaveLength(1);
    expect(JSON.parse(told()[0]!)).toMatchObject({ title: 'Spindles' });
  });

  it('keeps the changes and the thread right when it closes again while going on', async () => {
    const threadId = await cutOff('after');
    const again = createStudyAgent({ ...context, storage: closing('before', (name) => name === 'saveThreadCheckpoint') });
    await again.sendMessage('How long are they?', threadId).catch(() => {});
    reply(STREAM, streamReply({ content: 'Short.' }));

    expect(await agent.sendMessage('How long are they?', threadId)).toBe('Short.');

    expect(await made()).toHaveLength(1);
    expect(told()).toHaveLength(1);
  });
});

describe('a page closed before approved changes are saved', () => {
  it('makes them once, when the answer is asked for again', async () => {
    const threadId = await cutOff('before');
    expect(await made()).toHaveLength(0);
    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: true });
    reply(STREAM, streamReply({ content: 'Added.' }));
    let applied: AppliedBatch | undefined;

    expect(await agent.retry(threadId, { onApplied: (batch) => (applied = batch) })).toBe('Added.');

    expect(await made()).toHaveLength(1);
    expect(applied!.changes.map((change) => change.id)).toEqual([(await made())[0]!.id]);
  });

  it('makes none of them after another message, which tells the model none were', async () => {
    const threadId = await cutOff('before');
    reply(STREAM, streamReply({ content: 'Never mind.' }));

    await agent.sendMessage('Leave it', threadId);

    expect(await made()).toHaveLength(0);
    expect(told()).toEqual([expect.stringMatching(/^Tool error: Nothing was changed/)]);
  });
});

describe('a thread cut off as it saved changes on another device', () => {
  // Only the thread and the notes sync, so nothing here says whether the other device saved them.
  const fromElsewhere = async (threadId: string) => storage.write('deleteAgentThread', userId!, threadId);

  it('is never asked again, and tells the model they may have been made', async () => {
    const threadId = await cutOff('after');
    await fromElsewhere(threadId);

    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: false });
    expect(await agent.retry(threadId)).toBe('');
    reply(STREAM, streamReply({ content: 'I’ll look.' }));
    await agent.sendMessage('Did it work?', threadId);

    expect(await made()).toHaveLength(1);
    expect(told()).toEqual([expect.stringMatching(/may or may not have been made/)]);
  });

  it('still tells the model which of them the user declined', async () => {
    const id = seedNote({ title: 'Sleep' });
    const threadId = await cutOff('after', [spindles, ['delete_note', { id }]], [true, false]);
    await fromElsewhere(threadId);
    reply(STREAM, streamReply({ content: 'I’ll look.' }));

    await agent.sendMessage('Did it work?', threadId);

    expect(told()).toEqual([expect.stringMatching(/may or may not/), 'User declined.']);
    expect(getDocument(db, userId!, id)).toBeDefined();
  });
});
