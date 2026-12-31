// @vitest-environment node
import { getDocument } from '@memorylab/storage';
import { describe, expect, it, vi } from 'vitest';

import { createStudyAgent, type StudyAgent } from './agent';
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

/** Checks that the spindles note was made once, and that the model was told so by the message just sent. */
async function expectToldMade() {
  const notes = await made();
  expect(notes).toHaveLength(1);
  expect(JSON.parse(told()[0]!)).toMatchObject({ id: notes[0]!.id, title: 'Spindles' });
  expect(told().join()).not.toContain('cancelled');
}

const cutOff = (when: 'before' | 'after', changes = [spindles], answers = changes.map(() => true)) =>
  approve(closing(when, savesChanges), changes, () => {}, answers);

/** Answers the changes' review on a page with this storage, and gives the thread they're in. */
async function approve(storage: AgentStorage, changes = [spindles], approving = () => {}, answers = changes.map(() => true)) {
  const page = createStudyAgent({ ...context, storage });
  const threadId = await startThread();
  reply(STREAM, calls(...changes));
  let review: InterruptPayload | undefined;
  await page.sendMessage('Change my notes', threadId, { onInterrupt: (payload) => (review = payload) });
  if (review?.type !== 'operation-review') throw new Error('Expected a review');
  const [first, ...later] = review.plans!.map((plan, i) => ({ approvedActions: answers[i] ? plan.actions : [] }));
  approving();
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

    await expectToldMade();
  });

  // Each is a later or earlier moment than the one just after the changes are saved.
  it.each<[string, () => Promise<string>]>([
    ['once the step’s own results are kept, but not yet in the thread', async () => {
      let saved = false;
      return approve(closing('before', (name) => (saved ||= savesChanges(name)) && name === 'saveThreadCheckpoint'));
    }],
    ['before the thread has even the approval', async () => {
      const page = closing('after', savesChanges);
      let approving = false;
      const write = (async (name: string, ...args: unknown[]) => {
        if (approving && name === 'saveThreadCheckpoint') return undefined;
        return (page.write as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
      }) as AgentStorage['write'];
      return approve({ read: page.read, write }, [spindles], () => (approving = true));
    }],
    ['with a question of the same turn answered', async () => {
      const page = closing('after', savesChanges);
      const threadId = await approve(page, [spindles, ['ask_user', { question: 'Which deck?' }]]);
      expect(await agent.pendingQuestion(threadId)).toMatchObject({ type: 'clarification' });
      await createStudyAgent({ ...context, storage: page }).resume(threadId, ['Sleep']).catch(() => {});
      return threadId;
    }],
  ])('leaves them made once, shown and told as made, when it closes %s', async (_, close) => {
    const threadId = await close();
    expect(await made()).toHaveLength(1);

    expect(await agent.pendingQuestion(threadId)).toBeUndefined();
    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: true, applied: { changes: [{ before: null }] } });
    expect((await agent.threadHistory(threadId)).filter((message) => message.role === 'operation-result')).toMatchObject([{ approved: true, batch: expect.any(String) }]);
    reply(STREAM, streamReply({ content: 'Short.' }));
    await agent.sendMessage('How long are they?', threadId);

    await expectToldMade();
  });

  it.each<[string, (page: StudyAgent, threadId: string) => Promise<unknown>]>([
    ['asks whether it was answered', (page, threadId) => page.unanswered(threadId)],
    ['asks for the answer again', (page, threadId) => page.retry(threadId)],
    ['saves a quiz in it', (page, threadId) => page.recordQuiz(threadId, { id: 'quiz-1', title: 'Sleep', scope: { kind: 'deck', deckId: 'rest' }, mode: 'mixed', questions: [] })],
  ])('keeps one result of them when another tab goes on with the thread as this one %s', async (_, ask) => {
    const threadId = await cutOff('after');
    let release = () => {};
    let holding = false;
    const slow = createStudyAgent({
      ...context,
      storage: {
        write: storage.write,
        read: (async (name: string, ...args: unknown[]) => {
          const result = await (storage.read as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
          if (name === 'studyAiTurn' && !holding) {
            holding = true;
            await new Promise<void>((resolve) => (release = resolve));
          }
          return result;
        }) as AgentStorage['read'],
      },
    });
    const asking = ask(slow, threadId);
    await vi.waitFor(() => expect(holding).toBe(true));
    reply(STREAM, streamReply({ content: 'Short.' }));
    await agent.sendMessage('How long are they?', threadId);
    release();
    await asking.catch(() => {});

    expect((await agent.threadHistory(threadId)).filter((message) => message.role === 'operation-result')).toHaveLength(1);
    reply(STREAM, streamReply({ content: 'Yes.' }));
    await agent.sendMessage('Sure?', threadId);
    expect(told()).toHaveLength(1);
    await expectToldMade();
  });

  it('writes nothing to the thread to say so, as another tab can be going on with it', async () => {
    const threadId = await cutOff('after');
    const before = stored(threadId);

    await Promise.all([agent.unanswered(threadId), agent.pendingQuestion(threadId), agent.threadHistory(threadId)]);

    expect(stored(threadId)).toEqual(before);
  });
});

describe('a message stopped as it is sent', () => {
  it('is not sent to the model', async () => {
    const threadId = await startThread();
    reply(STREAM, streamReply({ content: 'Hello.' }));

    const sending = agent.sendMessage('Hi', threadId);
    agent.abort();

    expect(await sending).toBe('');
    expect(ai.sent).toHaveLength(0);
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

describe('a turn with approved changes and a question, opened on another device', () => {
  it('is not asked there again, as its changes may have been made', async () => {
    const page = closing('after', savesChanges);
    const threadId = await approve(page, [spindles, ['ask_user', { question: 'Which deck?' }]]);
    await createStudyAgent({ ...context, storage: page }).resume(threadId, ['Sleep']).catch(() => {});
    await storage.write('deleteAgentThread', userId!, threadId);

    expect(await agent.pendingQuestion(threadId)).toBeUndefined();
    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: false });
    expect(await made()).toHaveLength(1);
  });
});
