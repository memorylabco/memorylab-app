// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { changeLines, changeText } from './changeLines';
import { reply, agent, seed, seedDeck, seedNote, startThread, useAgentHarness } from './test/harness';
import { streamReply } from './test/fakeAiEndpoint';
import { WRITE_TOOLS } from './tools';
import type { InterruptPayload } from './types';

useAgentHarness();

/** The change a write tool's call is put to the user as, in words. */
async function worded(name: string, args: Record<string, unknown>, read?: string) {
  if (read) reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_0', name: 'get_notes_by_id', arguments: JSON.stringify({ noteId: read }) }] }));
  reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name, arguments: JSON.stringify(args) }] }));
  let review: InterruptPayload | undefined;
  await agent.sendMessage('Do it', await startThread(), { onInterrupt: (payload) => (review = payload) });
  if (review?.type !== 'operation-review') throw new Error('Expected a review');
  const action = review.value.actions[0]!;
  return { line: changeText(action), detail: changeLines[action.type]!(action).detail };
}

const seeded = () => {
  seed({ id: 'health', contentType: 'topic', title: 'Health' });
  seedDeck('Rest', { id: 'rest' });
  seedNote({ id: 'sleep', title: 'Sleep', tags: ['brain'] });
  seedNote({ id: 'naps', title: 'Naps' });
};

describe('a change in words', () => {
  it.each([
    ['create_note', { title: 'Spindles', content: 'Bursts.', deckId: 'rest', deckTitle: null, tags: ['waves'] }, 'Create note Spindles in Rest', '#waves'],
    ['create_note', { title: 'Spindles', content: 'Bursts.', deckId: null, deckTitle: null }, 'Create note Spindles, not in a deck', undefined],
    ['update_note', { id: 'sleep', title: 'Stages', addTags: ['rem'], removeTags: ['brain'] }, 'Edit Sleep', 'Rename to “Stages” · Add #rem · Remove #brain'],
    ['update_note', { id: 'sleep', addTags: ['brain'] }, 'Edit Sleep', 'Nothing to change'],
    ['move_note', { noteIds: ['sleep', 'naps'], deckId: 'rest' }, 'Move 2 notes to Rest', 'Sleep, Naps'],
    ['bulk_update_notes', { noteIds: ['sleep', 'naps'], addTags: ['rem'], isArchived: true }, 'Change 2 notes: add #rem, archive', 'Sleep, Naps'],
    ['archive_note', { id: 'sleep' }, 'Archive Sleep', undefined],
    ['delete_note', { id: 'sleep' }, 'Delete Sleep', undefined],
    ['create_topic', { title: 'Biology' }, 'Create topic Biology', undefined],
    ['create_deck', { title: 'Dreams', topicId: 'health', description: 'What they are' }, 'Create deck Dreams in Health', 'What they are'],
  ])('says what %s does', async (name, args, line, detail) => {
    seeded();

    expect(await worded(name, args)).toEqual({ line, detail });
  });

  const sleep = 'Sleep has four stages, and each night goes through them about five times. Dreams come mostly in the last.';
  it.each([
    ['adds to it', sleep, `${sleep} It is called REM.`, ''],
    ['leaves its end out', sleep, 'Sleep has four stages, and each night goes through them about five times.', ', removing 6 words'],
    ['puts less in the place of its end', sleep, 'Sleep has four stages, and each night goes through them about five times. REM is last.', ', removing 3 words'],
    ['puts as much in the place of a word', sleep, sleep.replace('four', 'three'), ''],
    ['adds at its start and leaves its end out', sleep, 'Rest well. Sleep has four stages, and each night goes through them about five times.', ', removing 6 words'],
    ['takes a mark out', '- Sleep has four stages', 'Sleep has four stages', ''],
    ['leaves out one word', sleep, sleep.replace('mostly ', ''), ', removing 1 word'],
    ['leaves out some of a text in Chinese', '睡眠有四个阶段。梦多在最后。', '睡眠有四个阶段。', ', removing 5 words'],
    ['is another text altogether', sleep, 'Naps are short.', ', removing 16 words'],
  ])('says how many words new text removes from a note, when it %s', async (_, before, after, removing) => {
    seedNote({ id: 'sleep', title: 'Sleep', content: before });

    expect((await worded('update_note', { id: 'sleep', content: after }, 'sleep')).detail).toBe(`Change its text${removing}`);
  });

  it('is quick for a rewrite of a long note, as a card says it again at each letter typed', () => {
    const action = {
      type: 'update_note',
      label: 'Sleep',
      payload: { content: 'one two three four five '.repeat(2000) },
      before: { content: 'alpha beta gamma delta epsilon '.repeat(2000) },
    };
    changeText(action);
    const started = performance.now();
    for (let i = 0; i < 10; i++) expect(changeLines.update_note!({ ...action, payload: { content: `${action.payload.content}${i}` } }).detail).toBe('Change its text, removing 10000 words');

    // Lining all the words up takes seconds each time.
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('has words for every tool that changes notes', () => {
    expect(Object.keys(changeLines).sort()).toEqual([...WRITE_TOOLS].sort());
  });
});
