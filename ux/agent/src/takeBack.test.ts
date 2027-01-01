// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { createStudyAgent } from './agent';
import { agent, ai, context, reply, seedNote, startThread, useAgentHarness } from './test/harness';
import { streamReply } from './test/fakeAiEndpoint';

useAgentHarness();

const STREAM = '/ai/completion/stream';
const fail = () => reply(STREAM, { calls: [], response: () => new Response(null, { status: 500 }) });
const calls = (name: string, args: Record<string, unknown>) =>
  streamReply({ toolCalls: [{ id: `call_${name}`, name, arguments: JSON.stringify(args) }] });

const failToSend = async (message: string, threadId: string) =>
  expect(agent.sendMessage(message, threadId, { canTakeBack: true })).rejects.toThrow();

const say = async (message: string, threadId: string, answer: string) => {
  reply(STREAM, streamReply({ content: answer }));
  await agent.sendMessage(message, threadId, { canTakeBack: true });
};

const said = async (threadId: string) => (await agent.threadHistory(threadId)).map(({ content }) => content);

describe('a message taken back after it failed', () => {
  it('leaves the thread as it was before it, answered, and the next message is sent without it', async () => {
    const threadId = await startThread();
    await say('What is osmosis?', threadId, 'Water crossing a membrane.');
    fail();
    await failToSend('And diffusion?', threadId);

    expect(await agent.takeBack(threadId, 'And diffusion?')).toBe(false);

    expect(await said(threadId)).toEqual(['What is osmosis?', 'Water crossing a membrane.']);
    expect(await agent.unanswered(threadId)).toBeUndefined();
    await say('And diffusion, simply?', threadId, 'Particles spreading out.');
    expect(ai.sent.at(-1)!.body.messages.map(({ content }) => content)).toEqual([
      'What is osmosis?',
      'Water crossing a membrane.',
      'And diffusion, simply?',
    ]);
  });

  it('says the thread holds nothing when it was the first', async () => {
    const threadId = await startThread();
    fail();
    await failToSend('What is osmosis?', threadId);

    expect(await agent.takeBack(threadId, 'What is osmosis?')).toBe(true);
  });

  it('says so too when the thread never got it', async () => {
    expect(await agent.takeBack(await startThread(), 'What is osmosis?')).toBe(true);
  });

  it('takes the tools it ran with it', async () => {
    seedNote({ title: 'VMs', content: 'Compute.' });
    const threadId = await startThread();
    await say('Hi', threadId, 'Hello.');
    reply(STREAM, calls('search_notes', { query: 'vms' }));
    fail();
    await failToSend('What are VMs?', threadId);

    await agent.takeBack(threadId, 'What are VMs?');

    await say('What is a VM?', threadId, 'Compute.');
    expect(ai.sent.at(-1)!.body.messages.map(({ role }) => role)).toEqual(['user', 'assistant', 'user']);
  });

  it('leaves the thread waiting on the question it was sent in place of an answer to', async () => {
    const threadId = await startThread();
    reply(STREAM, calls('ask_user', { question: 'Which deck?' }));
    await agent.sendMessage('Move it', threadId, { canTakeBack: true });
    fail();
    await failToSend('Never mind', threadId);

    await agent.takeBack(threadId, 'Never mind');

    expect(await agent.pendingQuestion(threadId)).toMatchObject({ type: 'clarification', value: [{ question: 'Which deck?' }] });
    reply(STREAM, streamReply({ content: 'Moved.' }));
    expect(await agent.resume(threadId, ['Biology'])).toBe('Moved.');
  });

  it('is taken back by an app opened again since', async () => {
    const threadId = await startThread();
    await say('Hi', threadId, 'Hello.');
    fail();
    await failToSend('What is osmosis?', threadId);

    await createStudyAgent(context).takeBack(threadId, 'What is osmosis?');

    expect(await said(threadId)).toEqual(['Hi', 'Hello.']);
  });
});

describe('a message stays in its thread', () => {
  it('once it is answered', async () => {
    const threadId = await startThread();
    await say('Hi', threadId, 'Hello.');

    expect(await agent.takeBack(threadId, 'Hi')).toBe(false);

    expect(await said(threadId)).toEqual(['Hi', 'Hello.']);
  });

  it('while Study AI waits for the user to answer about it', async () => {
    const threadId = await startThread();
    reply(STREAM, calls('ask_user', { question: 'Which deck?' }));
    await agent.sendMessage('Move it', threadId, { canTakeBack: true });

    expect(await agent.takeBack(threadId, 'Move it')).toBe(false);

    expect(await agent.pendingQuestion(threadId)).toMatchObject({ type: 'clarification' });
    expect(await said(threadId)).toEqual(['Move it']);
  });

  it('when it is not the one that failed', async () => {
    const threadId = await startThread();
    await say('Hi', threadId, 'Hello.');
    fail();
    await failToSend('What is osmosis?', threadId);

    expect(await agent.takeBack(threadId, 'Hi')).toBe(false);

    expect(await said(threadId)).toEqual(['Hi', 'Hello.', 'What is osmosis?']);
  });

  it('when a quiz it asked for is saved after it', async () => {
    const threadId = await startThread();
    fail();
    await failToSend('Quiz me', threadId);
    await agent.recordQuiz(threadId, { id: 'quiz-1', title: 'Sleep', scope: { kind: 'deck', deckId: 'rest' }, mode: 'mixed', questions: [] });

    expect(await agent.takeBack(threadId, 'Quiz me')).toBe(false);

    expect((await agent.threadHistory(threadId)).map(({ role }) => role).sort()).toEqual(['quiz-summary', 'user']);
  });

  it('when it was sent again elsewhere since, after another message', async () => {
    const threadId = await startThread();
    await say('Hi', threadId, 'Hello.');
    const elsewhere = createStudyAgent(context);
    reply(STREAM, streamReply({ content: 'Sure.' }));
    await elsewhere.sendMessage('Help me', threadId);
    fail();
    await expect(elsewhere.sendMessage('What is osmosis?', threadId)).rejects.toThrow();

    expect(await agent.takeBack(threadId, 'What is osmosis?')).toBe(false);

    expect(await said(threadId)).toEqual(['Hi', 'Hello.', 'Help me', 'Sure.', 'What is osmosis?']);
  });
});
