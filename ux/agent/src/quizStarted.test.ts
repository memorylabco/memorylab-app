// @vitest-environment node
import { describe, expect, it } from 'vitest';

import type { QuizRecord, QuizScope } from './quizRecord';
import { agent, reply, startThread, useAgentHarness } from './test/harness';
import { streamReply } from './test/fakeAiEndpoint';

useAgentHarness();

const STREAM = '/ai/completion/stream';
const deck: QuizScope = { kind: 'deck', deckId: 'rest', total: 3 };
const record = (scope: QuizScope): QuizRecord => ({ id: 'quiz-1', title: 'Rest', scope, mode: 'mixed', questions: [] });

/** Starts a quiz in a thread, in a card that gives this for it, and says so. */
async function start(threadId: string, started: { title: string; scope: QuizScope } | string) {
  const args = JSON.stringify({ topic: 'Rest', total: 3 });
  reply(STREAM, streamReply({ toolCalls: [{ id: crypto.randomUUID(), name: 'start_quiz', arguments: args }] }));
  reply(STREAM, streamReply({ content: 'Your quiz is open.' }));
  await agent.sendMessage('Quiz me', threadId, { onQuiz: async () => started });
}

const shown = async (threadId: string) => 
  (await agent.threadHistory(threadId)).map((message) => (message.role === 'quiz-started' ? `quiz ${message.finished ? 'done' : 'left'}` : message.role));

describe('a quiz opened in its own card', () => {
  it('is in the thread with what it covers until a quiz on the same is finished', async () => {
    const threadId = await startThread();
    await start(threadId, { title: 'Rest', scope: deck });
    expect((await agent.threadHistory(threadId))[1]).toEqual({ role: 'quiz-started', content: '', title: 'Rest', scope: deck });
    expect(await shown(threadId)).toEqual(['user', 'quiz left', 'assistant']);

    // A scope read back from a link can hold its fields in another order.
    await agent.recordQuiz(threadId, record({ total: 3, deckId: 'rest', kind: 'deck' }));

    expect(await shown(threadId)).toEqual(['user', 'quiz done', 'assistant', 'quiz-summary']);
  });

  it('stays when a quiz on something else is finished, or it is started again after', async () => {
    const threadId = await startThread();
    await start(threadId, { title: 'Rest', scope: deck });
    await agent.recordQuiz(threadId, record({ kind: 'deck', deckId: 'work' }));
    expect(await shown(threadId)).toEqual(['user', 'quiz left', 'assistant', 'quiz-summary']);

    await agent.recordQuiz(threadId, { ...record(deck), id: 'quiz-2' });
    await start(threadId, { title: 'Rest', scope: deck });

    expect(await shown(threadId)).toEqual(['user', 'quiz done', 'assistant', 'quiz-summary', 'quiz-summary', 'user', 'quiz left', 'assistant']);
  });

  it('is not shown for an app that gives only its title', async () => {
    const threadId = await startThread();

    await start(threadId, 'Rest');

    expect(await shown(threadId)).toEqual(['user', 'assistant']);
  });
});
