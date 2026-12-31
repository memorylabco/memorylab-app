// @vitest-environment node
import { updateDocument } from '@memorylab/storage';
import { describe, expect, it } from 'vitest';

import { streamReply } from './test/fakeAiEndpoint';
import { agent, ai, context, db, reply, seedNote, startThread, stored, useAgentHarness, userId } from './test/harness';
import type { InterruptPayload, MessageAttachment, OperationAction } from './types';

useAgentHarness();

const STREAM = '/ai/completion/stream';
const calls = (...list: [string, Record<string, unknown>][]) =>
  streamReply({ toolCalls: list.map(([name, args], i) => ({ id: `call_${ai.sent.length}_${i}`, name, arguments: JSON.stringify(args) })) });

// Longer than a search gives of a note.
const start = 'The Krebs cycle runs in the matrix of the mitochondrion. '.repeat(9);
const end = 'Its acids, in order: citrate, isocitrate, ketoglutarate, succinate, fumarate, malate, oxaloacetate.';
const whole = `${start}${end}`;
const added = ' Hans Krebs described the cycle in 1937.';

const krebs = (content = whole) => seedNote({ title: 'Krebs cycle', content });

/** Sends a message, and gives the change put to the user, if any. */
async function send(threadId: string, message = 'Add to my note on the Krebs cycle that Hans Krebs described it in 1937', attachments?: MessageAttachment[]) {
  let action: OperationAction | undefined;
  const onInterrupt = (payload: InterruptPayload) => {
    if (payload.type === 'operation-review') action = payload.value.actions[0];
  };
  await agent.sendMessage(message, threadId, { onInterrupt, attachments });
  return action;
}

/** The last answer the model was given to a tool call. */
const told = () => ai.sent.at(-1)!.body.messages.findLast((message) => message.role === 'tool')!.content!;

describe('a note longer than a search gives', () => {
  it.each([
    ['search_notes', () => ({ query: 'Krebs' })],
    ['get_notes_by_deck', () => ({ deckId: 'deck', includeContent: true })],
  ])('is said to be cut, in the answer of %s', async (name, args) => {
    seedNote({ id: 'long', title: 'Krebs cycle', content: whole, topicId: 'deck' });
    seedNote({ id: 'short', title: 'Krebs', content: 'A biochemist.', topicId: 'deck' });
    reply(STREAM, calls([name, args()]));
    reply(STREAM, streamReply({ content: 'Found.' }));

    await send(await startThread(), 'What have I on Krebs?');

    const found = JSON.parse(told()) as { id: string; content: string; cut?: string }[];
    const given = (id: string) => found.find((note) => note.id === id)!;
    expect(whole.startsWith(given('long').content)).toBe(true);
    expect(given('long').cut).toMatch(/get_notes_by_id/);
    expect(given('short')).not.toHaveProperty('cut');
  });
});

describe('new text for a note the model has read only the start of', () => {
  it('is not put to the user when it loses the rest, and the model is told to read the whole note', async () => {
    const id = krebs();
    reply(STREAM, calls(['search_notes', { query: 'Krebs cycle' }]));
    reply(STREAM, calls(['update_note', { id, content: `${start.slice(0, 500)}${added}` }]));
    reply(STREAM, calls(['get_notes_by_id', { noteId: id }]));
    reply(STREAM, calls(['update_note', { id, content: `${whole}${added}` }]));

    const action = await send(await startThread());

    expect(ai.sent[2]!.body.messages.at(-1)!.content).toMatch(/^Tool error: .*get_notes_by_id/);
    expect(action!.payload!.content).toBe(`${whole}${added}`);
    expect(stored(id)).toMatchObject({ content: whole });
  });

  it('is put to the user when it keeps every word', async () => {
    const id = krebs();
    reply(STREAM, calls(['update_note', { id, content: `${whole}${added}` }]));

    expect((await send(await startThread()))!.payload!.content).toBe(`${whole}${added}`);
  });

  it('is not put to the user when it loses only the notes its links go to, which a search leaves out', async () => {
    const other = seedNote({ title: 'Glycolysis' });
    const id = krebs(`Follows [[${other}|Glycolysis]].`);
    reply(STREAM, calls(['search_notes', { query: 'Krebs cycle' }]));
    reply(STREAM, calls(['update_note', { id, content: `Follows Glycolysis.${added}` }]));
    reply(STREAM, streamReply({ content: 'Sorry.' }));

    expect(await send(await startThread())).toBeUndefined();
    expect(told()).toMatch(/^Tool error: .*get_notes_by_id/);
  });
});

describe('an addition to a note', () => {
  // The completion endpoint ends an answer at 4,000 tokens, which is about 16,000 characters.
  const long = `${'The Krebs cycle runs in the matrix of the mitochondrion. '.repeat(500)}${end}`;
  const sentence = 'Hans Krebs described it in 1937.';
  const put = async (id: string, add: Record<string, unknown>) => {
    reply(STREAM, calls(['update_note', { id, add }]));
    return (await send(await startThread()))?.payload?.content;
  };

  it('goes at the end of a note longer than the model can write out, and leaves the rest as it was', async () => {
    const id = krebs(long);
    const threadId = await startThread();
    reply(STREAM, calls(['search_notes', { query: 'Krebs cycle' }]));
    reply(STREAM, calls(['update_note', { id, add: { text: sentence, where: 'end' } }]));
    const action = await send(threadId);
    expect(action).toMatchObject({ payload: { content: `${long} ${sentence}` }, before: { content: long } });
    reply(STREAM, streamReply({ content: 'Added.' }));

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(stored(id)).toMatchObject({ content: `${long} ${sentence}` });
  });

  it.each([
    ['a sentence after a sentence', 'Runs in the matrix.', sentence, `Runs in the matrix. ${sentence}`],
    ['a sentence before the line breaks a note ends with', 'Runs in the matrix.\n', sentence, `Runs in the matrix. ${sentence}\n`],
    ['a sentence after a list', 'Acids:\n\n- citrate', sentence, `Acids:\n\n- citrate\n\n${sentence}`],
    ['an item after a list', 'Acids:\n\n- citrate', '- malate', 'Acids:\n\n- citrate\n- malate'],
    ['a list after a sentence', 'Acids:', '- citrate\n- malate', 'Acids:\n\n- citrate\n- malate'],
    ['a paragraph the model starts itself', 'Runs in the matrix.', `\n\n${sentence}`, `Runs in the matrix.\n\n${sentence}`],
    ['the first words of an empty note', '', sentence, sentence],
  ])('puts %s on its own terms', async (_, before, text, after) => {
    expect(await put(krebs(before), { text, where: 'end' })).toBe(after);
  });

  it('goes after the words it names', async () => {
    const id = krebs('Runs in the matrix. Makes ATP.\n\nNamed after Krebs.');

    expect(await put(id, { text: 'It needs oxygen.', where: 'after', words: 'Makes ATP.' })).toBe('Runs in the matrix. Makes ATP. It needs oxygen.\n\nNamed after Krebs.');
    expect(await put(id, { text: '- citrate', where: 'after', words: 'Runs in the matrix.' })).toBe('Runs in the matrix.\n\n- citrate\n\nMakes ATP.\n\nNamed after Krebs.');
  });

  it.each([
    ['are not in the note', { text: sentence, where: 'after', words: 'Makes glucose.' }, /The note has no "/],
    ['are in it more than once', { text: sentence, where: 'after', words: 'the' }, /more than once/],
  ])('is not put to the user when the words it goes after %s', async (_, add, why) => {
    const id = krebs('Runs in the matrix of the cell.');
    reply(STREAM, calls(['update_note', { id, add }]));
    reply(STREAM, streamReply({ content: 'Sorry.' }));

    expect(await send(await startThread())).toBeUndefined();
    expect(told()).toMatch(why);
  });

  it('is not put to the user beside new text for the whole note', async () => {
    const id = krebs();
    reply(STREAM, calls(['update_note', { id, content: whole, add: { text: sentence, where: 'end' } }]));
    reply(STREAM, streamReply({ content: 'Sorry.' }));

    expect(await send(await startThread())).toBeUndefined();
    expect(told()).toMatch(/^Tool error: .*not both/);
  });
});

describe('a note edited while its change is being worked out', () => {
  it('is not put to the user without that edit', async () => {
    const other = seedNote({ title: 'Glycolysis' });
    const id = krebs('Runs in the matrix.');
    const { read } = context.storage;
    // The note is edited as the new text's link is looked up.
    context.storage.read = (async (name: string, ...args: unknown[]) => {
      if (name === 'getDocument' && args[1] === other) updateDocument(db, userId!, id, { content: 'Runs in the matrix. Typed since by hand.' });
      return (read as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
    }) as typeof read;
    const threadId = await startThread();
    reply(STREAM, calls(['update_note', { id, content: `Runs in the matrix. It follows [[${other}|glycolysis]].` }]));
    reply(STREAM, streamReply({ content: 'Added.' }));

    const action = await send(threadId);
    if (action) await agent.resume(threadId, { approvedActions: [action] });

    expect(stored(id)!.content).toContain('Typed since by hand.');
  });
});

describe('several changes in one turn', () => {
  /** Has the model ask for the changes together, and gives those put to the user, and what the model is told of each. */
  async function together(...list: [string, Record<string, unknown>][]) {
    const threadId = await startThread();
    reply(STREAM, calls(...list));
    let plans: OperationAction[] = [];
    await agent.sendMessage('Do it', threadId, {
      onInterrupt: (payload) => {
        if (payload.type === 'operation-review') plans = payload.plans!.map((plan) => plan.actions[0]!);
      },
    });
    reply(STREAM, streamReply({ content: 'Done.' }));
    const [, ...later] = plans;
    await agent.resume(threadId, { approvedActions: [plans[0]!], later: later.map((action) => ({ approvedActions: [action] })) });
    return { plans, told: ai.sent.at(-1)!.body.messages.filter((message) => message.role === 'tool').map((message) => message.content!) };
  }

  it('put only the first change of a note’s text to the user, as the next would bring it back once declined', async () => {
    const id = krebs('Runs in the matrix.');

    const { plans, told } = await together(['update_note', { id, add: { text: 'One.', where: 'end' } }], ['update_note', { id, add: { text: 'Two.', where: 'end' } }], ['update_note', { id, addTags: ['biology'] }]);

    expect(plans.map((action) => action.payload)).toMatchObject([{ content: 'Runs in the matrix. One.' }, { addTags: ['biology'] }]);
    expect(told[1]).toMatch(/^Tool error: .*one call/);
    expect(stored(id)).toMatchObject({ content: 'Runs in the matrix. One.', tags: ['biology'] });
  });

  it('are still put to the user when another adds to a note that is gone', async () => {
    const id = krebs('Runs in the matrix.');

    const { plans, told } = await together(['update_note', { id: 'gone', add: { text: 'One.', where: 'after', words: 'matrix.' } }], ['update_note', { id, add: { text: 'Two.', where: 'end' } }]);

    expect(plans.map((action) => action.payload!.id)).toEqual([id]);
    expect(told[0]).toMatch(/^Tool error: .*not found/i);
  });

  it('are still put to the user when the words another goes after are edited as it is worked out', async () => {
    const [a, b] = [krebs('Runs in the matrix.'), krebs('Makes ATP.')];
    const { read } = context.storage;
    let reads = 0;
    context.storage.read = (async (name: string, ...args: unknown[]) => {
      const doc = await (read as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
      if (name === 'getDocument' && args[1] === a && ++reads === 1) updateDocument(db, userId!, a, { content: 'Runs elsewhere.' });
      return doc;
    }) as typeof read;

    const { plans, told } = await together(['update_note', { id: a, add: { text: 'One.', where: 'after', words: 'matrix.' } }], ['update_note', { id: b, add: { text: 'Two.', where: 'end' } }]);

    expect(plans.map((action) => action.payload!.id)).toEqual([b]);
    expect(told[0]).toMatch(/^Tool error: .*(The note has no|was edited)/);
    expect(stored(a)).toMatchObject({ content: 'Runs elsewhere.' });
  });
});

describe('new text that leaves some of the note out', () => {
  const shorter = `${start}${added}`;

  it.each<[string, (id: string) => Promise<OperationAction | undefined>]>([
    ['its whole text was read', async (id) => {
      reply(STREAM, calls(['get_notes_by_id', { noteId: id }]));
      reply(STREAM, calls(['update_note', { id, content: shorter }]));
      return send(await startThread(), 'Drop the list of acids');
    }],
    ['it was sent with the message', async (id) => {
      reply(STREAM, calls(['update_note', { id, content: shorter }]));
      return send(await startThread(), 'Drop the list of acids', [{ type: 'mention', id, title: 'Krebs cycle', contentType: 'note', content: whole }]);
    }],
  ])('is put to the user once %s', async (_, propose) => {
    const id = krebs();

    expect((await propose(id))!.payload!.content).toBe(shorter);
  });

  it('is put to the user after the model wrote that text itself, in the same thread', async () => {
    const id = krebs();
    const threadId = await startThread();
    reply(STREAM, calls(['update_note', { id, content: `${whole}${added}` }]));
    const first = await send(threadId);
    reply(STREAM, streamReply({ content: 'Added.' }));
    await agent.resume(threadId, { approvedActions: [first!] });
    reply(STREAM, calls(['update_note', { id, content: whole }]));

    expect((await send(threadId, 'Take that out again'))!.payload!.content).toBe(whole);
  });

  it('is not put to the user when the note was edited after the model read it', async () => {
    const id = krebs();
    const threadId = await startThread();
    reply(STREAM, calls(['get_notes_by_id', { noteId: id }]));
    reply(STREAM, streamReply({ content: 'It is about the cycle.' }));
    await send(threadId, 'What does my note say?');
    updateDocument(db, userId!, id, { content: `${whole} Typed since by hand.` });
    reply(STREAM, calls(['update_note', { id, content: `${whole}${added}` }]));
    reply(STREAM, streamReply({ content: 'Sorry.' }));

    expect(await send(threadId)).toBeUndefined();
    expect(told()).toMatch(/^Tool error: .*get_notes_by_id/);
  });
});

describe('an approved change to a note edited while its review waited', () => {
  it('is not made, so the newer writing stays, and the model is told', async () => {
    const id = krebs();
    const threadId = await startThread();
    reply(STREAM, calls(['update_note', { id, content: `${whole}${added}` }]));
    const action = await send(threadId);
    updateDocument(db, userId!, id, { content: `${whole} Typed since by hand.` });
    reply(STREAM, streamReply({ content: 'It changed.' }));

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(stored(id)).toMatchObject({ content: `${whole} Typed since by hand.` });
    expect(told()).toMatch(/^Tool error: Nothing was changed.*edited/);
  });

  it('is still made when only its title or tags changed', async () => {
    const id = krebs();
    const threadId = await startThread();
    reply(STREAM, calls(['update_note', { id, content: `${whole}${added}` }]));
    const action = await send(threadId);
    updateDocument(db, userId!, id, { tags: ['biology'] });
    reply(STREAM, streamReply({ content: 'Added.' }));

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(stored(id)).toMatchObject({ content: `${whole}${added}`, tags: ['biology'] });
  });
});
