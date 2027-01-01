// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { changeLines } from './changeLines';
import { streamReply } from './test/fakeAiEndpoint';
import { agent, ai, reply, seedNote, startThread, stored, useAgentHarness } from './test/harness';
import type { InterruptPayload, OperationAction } from './types';

useAgentHarness();

const STREAM = '/ai/completion/stream';
const call = (args: Record<string, unknown>) => streamReply({ toolCalls: [{ id: 'call_1', name: 'update_note', arguments: JSON.stringify(args) }] });
const told = () => ai.sent.at(-1)!.body.messages.findLast((message) => message.role === 'tool')!.content!;

/** Asks for a change of a note with this text, and gives its review, if it's put to the user, and its thread. */
async function propose(content: string, change: Record<string, unknown>) {
  const id = seedNote({ title: 'Tides', content });
  const threadId = await startThread();
  reply(STREAM, call({ id, ...change }));
  reply(STREAM, streamReply({ content: 'Done.' }));
  let action: OperationAction | undefined;
  await agent.sendMessage('Change my note', threadId, {
    onInterrupt: (payload: InterruptPayload) => {
      if (payload.type === 'operation-review') action = payload.value.actions[0];
    },
  });
  return { id, threadId, action };
}

const after = async (content: string, change: Record<string, unknown>) => (await propose(content, change)).action?.payload?.content;
const swap = (old: string, next: string, more = {}) => ({ replace: [{ old, new: next, ...more }] });

describe('words replaced in a note', () => {
  it('are gone, with the new ones in their place and nothing else changed, in a note of any length', async () => {
    const long = 'The Moon pulls the sea into two bulges. '.repeat(700);
    const note = `${long}They come about 7 days apart.`;

    const { id, threadId, action } = await propose(note, swap('about 7 days', 'roughly a week'));

    expect(action!.payload!.content).toBe(`${long}They come roughly a week apart.`);
    expect(changeLines.update_note!(action!).detail).toBe('Change its text');
    await agent.resume(threadId, { approvedActions: [action!] });
    expect(stored(id)).toMatchObject({ content: `${long}They come roughly a week apart.` });
  });

  it.each([
    ['words in the middle of a sentence', 'The current stops at noon.', 'at noon', 'The current stops.'],
    ['a sentence', 'One. Two. Three.', 'Two.', 'One. Three.'],
    ['the first words', 'So the current stops.', 'So', 'the current stops.'],
    ['the last sentence', 'One. Two.', 'Two.', 'One.'],
    ['an item of a list, by its words', '- citrate\n- malate\n- fumarate', 'malate', '- citrate\n- fumarate'],
    ['an item of a list, whole', '- citrate\n- malate\n- fumarate', '- malate', '- citrate\n- fumarate'],
    ['an item of a list, with its line break', 'Acids:\n\n- citrate\n- malate\n\nThree.', '- malate\n', 'Acids:\n\n- citrate\n\nThree.'],
    ['a paragraph', 'One.\n\nTwo.\n\nThree.', 'Two.', 'One.\n\nThree.'],
    ['a paragraph, with the space around it', 'One.\n\nTwo.\n\nThree.', '\n\nTwo.\n\n', 'One.\n\nThree.'],
    ['the last paragraph', 'One.\n\nTwo.', 'Two.', 'One.'],
    ['words before a comma', 'Salt, rope, and coal.', 'rope,', 'Salt, and coal.'],
    ['words between two commas', 'Salt, rope, and coal.', 'rope', 'Salt, and coal.'],
    ['all of a sentence but its full stop', 'One. Two. Three.', 'Two', 'One. Three.'],
    ['all of a paragraph but its full stop', 'One.\n\nTwo.', 'Two', 'One.'],
    ['all of a paragraph but its question mark', 'One.\n\nTwo?\n\nThree.', 'Two', 'One.\n\nThree.'],
    ['words after a comma, up to the full stop', 'They take être, and agree. Next.', 'and agree', 'They take être. Next.'],
  ])('leave no gap when they are deleted: %s', async (_, before, old, want) => {
    expect(await after(before, swap(old, ''))).toBe(want);
  });

  it('can be several at once, with text added too', async () => {
    const change = { replace: [{ old: 'thier', new: 'their' }, { old: 'can not', new: 'cannot' }], add: { text: 'It is true.', where: 'end' } };

    expect(await after('Cells make thier ATP. They can not run it.', change)).toBe('Cells make their ATP. They cannot run it. It is true.');
  });

  it('can be moved, by taking them out of one place and adding them in another', async () => {
    const change = { ...swap('Two.', ''), add: { text: 'Two.', where: 'after', words: 'Three.' } };

    expect(await after('One. Two. Three.', change)).toBe('One. Three. Two.');
  });

  it.each([
    ['whole words, where the note has them so', 'The category of cat.', 'cat', 'dog', 'The category of dog.'],
    ['part of a word, where only that is there', 'They recieved it.', 'recieve', 'receive', 'They received it.'],
    ['words of a language that puts no space between them', '睡眠有四个阶段。', '四个', '五个', '睡眠有五个阶段。'],
  ])('are %s', async (_, note, old, next, want) => {
    expect(await after(note, swap(old, next))).toBe(want);
  });

  const link = '[[f7a3b2c1-45-4c6d-8e9f-123456789abc|My Note]]';
  const site = '[the harbour](https://en.example.org/harbour/45)';

  it.each([
    ['a link’s note', `See ${link} for details.`, swap('45', '46')],
    ['a link’s web address', `See ${site} for details.`, swap('45', '46')],
    ['a link’s note, for text to go beside', `See ${link} for details.`, { add: { text: 'now', where: 'after', words: '45' } }],
  ])('are never found in the address of %s, which no one sees', async (_, note, change) => {
    expect((await propose(note, change)).action).toBeUndefined();
    expect(told()).toMatch(/The note has no "45"/);
  });

  it.each([
    ['the bar in a link', `See ${link} for details.`, '|'],
    ['words up to a link’s brackets', `See ${link} for details.`, 'See [['],
    ['the brackets of a web link', `See ${site} for details.`, ']('],
  ])('can’t be %s alone, which would break it', async (_, note, old) => {
    expect((await propose(note, swap(old, ''))).action).toBeUndefined();
  });

  it('are changed in the words of a link and not in its address', async () => {
    expect(await after(`At ${site}, the harbour is full.`, swap('harbour', 'port', { all: true }))).toBe('At [the port](https://en.example.org/harbour/45), the port is full.');
  });

  it.each([
    ['link', link, '[[Another]]', 'See [[Another]] for details.', `See ${link} for details.`],
    ['web address', 'https://en.example.org/harbour/45', 'https://en.example.org/port', 'See [the harbour](https://en.example.org/port).', `See ${site}.`],
  ])('can be a whole %s', async (_, old, next, want, note) => {
    expect(await after(note, swap(old, next))).toBe(want);
  });

  it.each([
    ['ordinary text', '|'],
    ['a table', '\\|'],
  ])('can be the note a link in %s goes to', async (_, bar) => {
    const [sun, moon] = [seedNote({ title: 'Sun' }), seedNote({ title: 'Moon' })];
    const note = (id: string) => `| Pulled by |\n| --- |\n| [[${id}${bar}the Moon]] |`;

    expect(await after(note(sun), swap(sun, moon))).toBe(note(moon));
  });

  it('can come after brackets that open no link, with a link further on', async () => {
    const note = (key: string) => `Type [[ on ${key}, then see [[${seeded}|the Moon]].`;
    const seeded = seedNote({ title: 'Moon' });

    expect(await after(note('Mac'), swap('Mac', 'Windows'))).toBe(note('Windows'));
  });

  it('are put back as they were typed, whatever a search pattern would make of them', async () => {
    expect(await after('It costs (about) 5.', swap('(about) 5', '$& $1'))).toBe('It costs $& $1.');
  });

  it('are all changed only when that is asked for', async () => {
    const note = 'The tide turns. The tide rises.';

    expect(await after(note, swap('tide', 'sea', { all: true }))).toBe('The sea turns. The sea rises.');
  });

  it.each([
    ['at the end', { where: 'end' }, 'One. Two. New.'],
    ['at the start', { where: 'start' }, 'New. One. Two.'],
    ['after words', { where: 'after', words: 'One.' }, 'One. New. Two.'],
    ['before words', { where: 'before', words: 'Two.' }, 'One. New. Two.'],
  ])('can have text added beside them, %s', async (_, place, want) => {
    expect(await after('One. Two.', { add: { text: 'New.', ...place } })).toBe(want);
  });

  it('stay a paragraph of their own when a paragraph is moved', async () => {
    const change = { ...swap('Two is long.', ''), add: { text: 'Two is long.', where: 'end' } };

    expect(await after('One.\n\nTwo is long.\n\nThree.', change)).toBe('One.\n\nThree.\n\nTwo is long.');
  });

  it.each([
    ['moved without being taken out', { add: { text: '- three NADH', where: 'end' } }],
    ['written out again with the ones beside them', swap('- one ATP', '- one ATP\n- three NADH')],
  ])('are not put to the user %s, which would leave them twice', async (_, change) => {
    expect((await propose('Yield:\n\n- three NADH\n- one ATP', change)).action).toBeUndefined();
    expect(told()).toMatch(/already has "- three NADH"/);
  });

  it('can go to the top of a list', async () => {
    const change = { ...swap('- fumarate', ''), add: { text: '- fumarate', where: 'before', words: '- citrate' } };

    expect(await after('Acids:\n\n- citrate\n- fumarate', change)).toBe('Acids:\n\n- fumarate\n- citrate');
  });

  it.each([
    ['before a paragraph after the table', { where: 'before', words: 'Most take avoir.' }],
    ['above its heading', { where: 'start' }],
    ['between its heading and the line under it', { where: 'after', words: '| Verb | Helper |' }],
  ])('can’t put a row of a table %s', async (_, place) => {
    const table = '| Verb | Helper |\n|---|---|\n| aller | être |\n\nMost take avoir.';

    expect((await propose(table, { add: { text: '| venir | être |', ...place } })).action).toBeUndefined();
    expect(told()).toMatch(/last row of the table/);
  });

  it.each([
    ['after part of a word', { add: { text: 'now', where: 'after', words: 'The tidal current stop' } }],
    ['before part of a word', { add: { text: 'now', where: 'before', words: 'ops.' } }],
    ['after part of a number, with words replaced too', { ...swap('tidal', 'sea'), add: { text: 'about', where: 'after', words: 'at 1' } }],
  ])('can’t have text put in %s, which would break it', async (_, change) => {
    expect((await propose('The tidal current stops. It turns at 12.', change)).action).toBeUndefined();
    expect(told()).toMatch(/part of a word/);
  });

  it('can have text put beside a whole word that is also part of another', async () => {
    expect(await after('The category of cat.', { add: { text: 'and dog', where: 'after', words: 'cat' } })).toBe('The category of cat and dog.');
  });

  it('are not put to the user twice when they are one word of a list', async () => {
    expect((await propose('- ATP\n- ADP', { add: { text: '- ATP', where: 'end' } })).action).toBeUndefined();
    expect(told()).toMatch(/already has "- ATP"/);
  });

  it('can’t put a row of a table where there is no table', async () => {
    const table = '| Verb | Helper |\n|---|---|\n| aller | être |';

    expect((await propose(`${table}\n\nMost take avoir.`, { add: { text: '| venir | être |', where: 'end' } })).action).toBeUndefined();
    expect(told()).toMatch(/last row of the table/);
  });

  it.each([
    ['after its last row', { where: 'after', words: '| aller | être |' }, '| Verb | Helper |\n|---|---|\n| aller | être |\n| venir | être |\n\nMost take avoir.'],
    ['before its first row', { where: 'before', words: '| aller | être |' }, '| Verb | Helper |\n|---|---|\n| venir | être |\n| aller | être |\n\nMost take avoir.'],
  ])('puts a row of a table in it, %s', async (_, place, want) => {
    expect(await after('| Verb | Helper |\n|---|---|\n| aller | être |\n\nMost take avoir.', { add: { text: '| venir | être |', ...place } })).toBe(want);
  });

  it('can’t be told where to go without the words they go beside', async () => {
    expect((await propose('One. Two.', { add: { text: 'New.', where: 'after' } })).action).toBeUndefined();
    expect(told()).toMatch(/Give words/);
  });

  it('can’t be told to go to the start of the note and beside words too', async () => {
    expect((await propose('One. Two.', { add: { text: 'New.', where: 'start', words: 'Two.' } })).action).toBeUndefined();
    expect(told()).toMatch(/the start of the whole note/);
  });

  it.each([
    ['are not in the note', 'The tide turns.', swap('The sea turns', 'It turns'), /no "The sea turns"/],
    ['are in it more than once', 'The tide turns. The tide rises.', swap('tide', 'sea'), /2 times/],
    ['are the same as the new ones', 'The tide turns.', swap('tide', 'tide'), /the same/],
    ['are none', 'The tide turns.', swap('', 'More'), /old/],
    ['are only a space', 'The tide turns.', swap(' ', '', { all: true }), /old/],
    ['come with new text for the whole note', 'The tide turns.', { ...swap('tide', 'sea'), content: 'The sea turns.' }, /not both/],
  ])('are not put to the user when they %s, and the model is told why', async (_, note, change, why) => {
    expect((await propose(note, change)).action).toBeUndefined();
    expect(told()).toMatch(/^Tool error: /);
    expect(told()).toMatch(why);
  });
});

describe('archiving or deleting a note the model names wrongly', () => {
  it.each(['archive_note', 'delete_note'])('is not put to the user, as with an entry of the note it was asked to delete (%s)', async (name) => {
    const id = seedNote({ title: 'Wars of the Lowlands', content: '### 1607: the fall of Brill\n\nPlague.' });
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name, arguments: JSON.stringify({ id, title: '1607: the fall of Brill' }) }] }));
    reply(STREAM, streamReply({ content: 'Sorry.' }));
    let asked = false;

    await agent.sendMessage('Delete the entry for 1607', await startThread(), { onInterrupt: () => (asked = true) });

    expect(asked).toBe(false);
    expect(told()).toMatch(/^Tool error: .*"Wars of the Lowlands".*replace/);
  });

  it('is put to the user when it only words the title another way', async () => {
    const id = seedNote({ title: 'Wars of the Lowlands' });
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'delete_note', arguments: JSON.stringify({ id, title: 'my note on the wars of the lowlands' }) }] }));
    let asked = false;

    await agent.sendMessage('Delete my note on the wars', await startThread(), { onInterrupt: () => (asked = true) });

    expect(asked).toBe(true);
  });
});

describe('what the model is told of a change it made to a note’s text', () => {
  const answer = async (content: string, change: Record<string, unknown>) => {
    const { threadId, action } = await propose(content, change);
    await agent.resume(threadId, { approvedActions: [action!] });
    return JSON.parse(told());
  };

  it('names the words taken out and those put in', async () => {
    expect(await answer('They come about 7 days apart.', swap('about 7 days', 'roughly a week'))).toMatchObject({ takenOut: ['about 7 days'], putIn: ['roughly a week'] });
  });

  it('says that nothing was taken out when text was only added', async () => {
    expect(await answer('They come about 7 days apart.', { add: { text: 'They come roughly a week apart.', where: 'end' } })).toMatchObject({
      takenOut: 'Nothing: every word the note had is still in it.',
      putIn: ['They come roughly a week apart.'],
    });
  });

  it('names only the words that changed when that is most of a short note', async () => {
    expect(await answer('It is very cold.', swap('very cold', 'boiling hot'))).toMatchObject({ takenOut: ['very cold'], putIn: ['boiling hot'] });
  });

  it('says that nothing was taken out by a long addition, and how much was put in', async () => {
    const added = Array.from({ length: 2500 }, (_, i) => `word${i}`).join(' ');

    expect(await answer('Kept as it was.', { add: { text: added, where: 'end' } })).toMatchObject({
      takenOut: 'Nothing: every word the note had is still in it.',
      putIn: '2500 words',
    });
  });

  it('counts the words really gone and new in a rewrite too large to list', async () => {
    const same = 'kept as it was '.repeat(100);
    const numbered = (word: string) => Array.from({ length: 1500 }, (_, i) => `${word}${i}`).join(' ');
    const id = seedNote({ title: 'Tides', content: `${same}${numbered('old')}` });
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_0', name: 'get_notes_by_id', arguments: JSON.stringify({ noteId: id }) }] }));
    reply(STREAM, call({ id, content: `${same}${numbered('new')}` }));
    let action: OperationAction | undefined;
    await agent.sendMessage('Rewrite it', threadId, { onInterrupt: (payload) => (action = payload.type === 'operation-review' ? payload.value.actions[0] : undefined) });
    reply(STREAM, streamReply({ content: 'Done.' }));
    await agent.resume(threadId, { approvedActions: [action!] });

    expect(JSON.parse(told())).toMatchObject({ takenOut: '1500 words', putIn: '1500 words' });
  });
});
