// @vitest-environment node
import { getDocument, updateDocument } from '@memorylab/storage';
import { beforeEach, describe, expect, it } from 'vitest';

import { createStudyAgent } from './agent';
import { chosenChanges } from './changeEdits';
import { changeLines } from './changeLines';
import { streamReply } from './test/fakeAiEndpoint';
import { agent, ai, context, db, invoke, reply, seed, seedDeck, seedNote, startThread, storage, stored, useAgentHarness, userId } from './test/harness';
import type { InterruptPayload, OperationAction } from './types';

useAgentHarness();

const STREAM = '/ai/completion/stream';

const toolCall = (name: string, args: Record<string, unknown>) =>
  streamReply({ toolCalls: [{ id: 'call_1', name, arguments: JSON.stringify(args) }] });

const answers = () => ai.sent.at(-1)!.body.messages.filter((message) => message.role === 'tool').map((message) => message.content!);

/** Proposes a change, and returns what its review shows, or undefined when none is asked for. */
async function propose(threadId: string, name: string, args: Record<string, unknown>) {
  reply(STREAM, toolCall(name, args));
  reply(STREAM, streamReply({ content: 'Over to you.' }));
  let review: InterruptPayload | undefined;
  await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
  return review?.type === 'operation-review' ? review.value.actions[0]! : undefined;
}

/** Applies a proposed change, and returns what the model is told of it. */
async function applied(name: string, args: Record<string, unknown>, edit: (action: OperationAction) => OperationAction = (action) => action) {
  const threadId = await startThread();
  const action = await propose(threadId, name, args);
  await agent.resume(threadId, { approvedActions: [edit(action!)] });
  return JSON.parse(answers()[0]!) as Record<string, unknown>;
}

const note = { title: 'Dendritic Cells', content: 'They present antigens.' };

describe('a new note proposed with a deck that may not be the one the user named', () => {
  it.each([
    ['no deckId', { deckTitle: 'Immunology' }, /deckId/],
    ['an empty deckId', { deckId: '', deckTitle: null }, /too short/],
    ['no word on whether the user named a deck', { deckId: null }, /deckTitle/],
    ['a deck named, but no id', { deckId: null, deckTitle: 'Immunology' }, /get_decks/],
    ["another deck's id", { deckId: 'biology', deckTitle: 'Chemistry' }, /"Biology".*"Chemistry".*ask_user/s],
  ])('is not put to the user, and the model is told why (%s)', async (_, deck, why) => {
    seedDeck('Biology', { id: 'biology' });
    const threadId = await startThread();

    expect(await propose(threadId, 'create_note', { ...note, ...deck })).toBeUndefined();

    expect(answers()).toEqual([expect.stringMatching(/^Tool error: /)]);
    expect(answers()[0]).toMatch(why);
    expect((await storage.read('allNotes', userId!)).length).toBe(0);
  });

  it.each(['biology', 'Bio', 'my Biology deck'])('is put to the user when they named the deck in other words (%s)', async (deckTitle) => {
    seedDeck('Biology', { id: 'biology' });

    const action = await propose(await startThread(), 'create_note', { ...note, deckId: 'biology', deckTitle });

    expect(action!.payload).toMatchObject({ deckId: 'biology', deckTitle: 'Biology' });
  });
});

describe("a new note given the deck whose name only holds the one the user named", () => {
  it('is not put to the user while they have a deck by that very name', async () => {
    seedDeck('Biology', { id: 'biology' });
    seedDeck('Marine Biology', { id: 'marine' });
    const threadId = await startThread();

    expect(await propose(threadId, 'create_note', { ...note, deckId: 'marine', deckTitle: 'biology' })).toBeUndefined();

    expect(answers()[0]).toContain('id="biology"');
  });
});

describe('two new decks with one name in the same turn', () => {
  const create = (id: string, more = {}) => ({ id, name: 'create_deck', arguments: JSON.stringify({ title: 'Tides', topicId: 'science', ...more }) });

  async function offered(...calls: ReturnType<typeof create>[]) {
    seed({ id: 'science', contentType: 'topic', title: 'Science' });
    reply(STREAM, streamReply({ toolCalls: calls }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', await startThread(), { onInterrupt: (payload) => (review = payload) });
    return review?.type === 'operation-review' ? review.plans!.length : 0;
  }

  it('are offered as one, unless the user asked for a second', async () => {
    expect(await offered(create('call_1'), create('call_2'))).toBe(1);
  });

  it('give the model no id for the deck not made yet', async () => {
    seed({ id: 'science', contentType: 'topic', title: 'Science' });
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [create('call_1'), create('call_2')] }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
    reply(STREAM, streamReply({ content: 'Done.' }));

    await agent.resume(threadId, { approvedActions: review!.type === 'operation-review' ? review!.value.actions : [] });

    const [made, refused] = answers();
    expect(await storage.read('decks', userId!)).toMatchObject([{ id: JSON.parse(made!).id }]);
    expect(refused).toMatch(/^Tool error: .*"Tides"/);
    expect(refused).not.toMatch(/id="/);
  });

  it('are both offered when the user asked for a second', async () => {
    expect(await offered(create('call_1'), create('call_2', { second: true }))).toBe(2);
  });
});

describe('content that changes while a turn waits for the user', () => {
  const call = (id: string, name: string, args: Record<string, unknown>) => ({ id, name, arguments: JSON.stringify(args) });
  const decks = async () => (await storage.read('decks', userId!)).map((deck) => deck.title);

  it("never moves the user's approval of one change to another", async () => {
    const topicId = seed({ contentType: 'topic', title: 'Science' });
    const kept = seedNote({ title: 'Kept' });
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [call('call_1', 'create_deck', { title: 'Tides', topicId }), call('call_2', 'delete_note', { id: kept })] }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
    if (review?.type !== 'operation-review') throw new Error('Expected a review');
    seedDeck('Tides');
    reply(STREAM, streamReply({ content: 'Done.' }));

    await agent.resume(threadId, { approvedActions: review.plans![0]!.actions, later: [{ approvedActions: [] }] });

    expect(stored(kept)).toMatchObject({ _deleted: false });
    expect(answers()[1]).toBe('User declined.');
    expect(await decks()).toEqual(['Tides']);
    expect(answers()[0]).toMatch(/^Tool error: .*already has the deck/);
  });

  it('never makes a change that was refused, and so not put to the user', async () => {
    const topicId = seed({ contentType: 'topic', title: 'Science' });
    const had = seedDeck('Tides');
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [call('call_1', 'create_deck', { title: 'Tides', topicId }), call('call_2', 'ask_user', { question: 'Which topic?' })] }));
    let asked: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (asked = payload) });
    expect(asked?.type).toBe('clarification');
    updateDocument(db, userId!, had, { title: 'Oceans' });
    reply(STREAM, streamReply({ content: 'Done.' }));

    await agent.resume(threadId, ['Science']);

    expect(await decks()).toEqual(['Oceans']);
    expect(answers()[0]).toMatch(/^Tool error: .*already has the deck/);
  });

  it('leaves alone a note its review said would stay as it is', async () => {
    const deckId = seedDeck('Immunology');
    const noteIds = [seedNote({ title: 'Moves' }), seedNote({ title: 'Stays', topicId: deckId })];
    const threadId = await startThread();
    const action = await propose(threadId, 'move_note', { noteIds, deckId });
    updateDocument(db, userId!, noteIds[1]!, { topicId: null });

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(noteIds.map((id) => stored(id)!.topicId)).toEqual([deckId, null]);
  });

  it('names every note a move did not make, with where each is now', async () => {
    const deckId = seedDeck('Immunology');
    const [a, b, c] = [seedNote({ title: 'A', topicId: deckId }), seedNote({ title: 'B' }), seedNote({ title: 'C' })];
    const threadId = await startThread();
    const action = await propose(threadId, 'move_note', { noteIds: [a, b, c], deckId });
    updateDocument(db, userId!, a, { topicId: null });
    updateDocument(db, userId!, b, { topicId: deckId });

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(JSON.parse(answers()[0]!)).toEqual({ deck: 'Immunology', moved: 1, alreadyThere: ['B'], leftAsTheyWere: ['A'] });
  });

  it('makes no change its review said there was none of', async () => {
    const id = seedNote({ title: 'Cells', tags: ['cells'] });
    const threadId = await startThread();
    const action = await propose(threadId, 'update_note', { id, title: 'Cells', addTags: ['cells', 'new'] });
    updateDocument(db, userId!, id, { title: 'My cells', tags: [] });

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(stored(id)).toMatchObject({ title: 'My cells', tags: ['new'] });
  });

  it('says how many notes a move made, when fewer than its review said', async () => {
    const deckId = seedDeck('Immunology');
    const noteIds = [seedNote({ title: 'A' }), seedNote({ title: 'B' })];
    const threadId = await startThread();
    const action = await propose(threadId, 'move_note', { noteIds, deckId });
    updateDocument(db, userId!, noteIds[1]!, { _deleted: true });

    await agent.resume(threadId, { approvedActions: [action!] });

    const result = (await agent.threadHistory(threadId)).find((message) => message.role === 'operation-result');
    expect(result?.role === 'operation-result' && result.plan.actions[0]!.payload).toMatchObject({ count: 1 });
  });

  it('makes an approved note in the deck it was approved for, though that deck was renamed', async () => {
    const deckId = seedDeck('Immunology');
    const threadId = await startThread();
    const action = await propose(threadId, 'create_note', { ...note, deckId, deckTitle: 'Immunology' });
    updateDocument(db, userId!, deckId, { title: 'Defences' });

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(JSON.parse(answers()[0]!)).toMatchObject({ deck: 'Defences' });
  });
});

describe('what the model is told once a change is applied', () => {
  it('names the deck a new note is in, and its tags', async () => {
    const deckId = seedDeck('Immunology');

    expect(await applied('create_note', { ...note, deckId, deckTitle: null, tags: ['cells', 'cells'] })).toMatchObject({
      title: 'Dendritic Cells',
      deck: 'Immunology',
      tags: ['cells'],
    });
  });

  it('says a new note is in no deck', async () => {
    const told = await applied('create_note', { ...note, deckId: null, deckTitle: null });

    expect(told.deck).toMatch(/no deck/);
  });

  it('gives a new note as the user edited it', async () => {
    const told = await applied('create_note', { ...note, deckId: null, deckTitle: null }, (action) => ({
      ...action,
      payload: { ...action.payload, title: 'Dendritic', content: 'Sentinels.' },
    }));

    expect(told).toMatchObject({ title: 'Dendritic', editedByUser: { title: 'Dendritic', content: 'Sentinels.' } });
  });

  it('says nothing of an edit the user did not make', async () => {
    expect(await applied('create_note', { ...note, deckId: null, deckTitle: null })).not.toHaveProperty('editedByUser');
  });

  it('names the links of a new note that go to no note', async () => {
    const thymus = seedNote({ title: 'Thymus' });

    const told = await applied('create_note', { ...note, content: `See [[${thymus}|Thymus]], [[n404|Spleen]] and [[Tonsils]].`, deckId: null, deckTitle: null });

    expect(told.linksToNoNote).toEqual(['Spleen', 'Tonsils']);
    expect(told).not.toHaveProperty('editedByUser');
    expect(getDocument(db, userId!, told.id as string)?.content).toBe(`See [[${thymus}|Thymus]], [[Spleen]] and [[Tonsils]].`);
  });

  it('keeps the links of a table in a new note, but those that go to no note', async () => {
    const thymus = seedNote({ title: 'Thymus' });
    const table = (spleen: string) => `| Organ |\n| --- |\n| [[${thymus}\\|Thymus]] |\n| ${spleen} |`;

    const told = await applied('create_note', { ...note, content: table('[[n404\\|Spleen]]'), deckId: null, deckTitle: null });

    expect(told.linksToNoNote).toEqual(['Spleen']);
    expect(getDocument(db, userId!, told.id as string)?.content).toBe(table('[[Spleen]]'));
  });

  it('keeps the text and the link after brackets that open no link', async () => {
    const thymus = seedNote({ title: 'Thymus' });
    const content = `Type [[ to start a link. See [[${thymus}|Thymus]].`;

    const told = await applied('create_note', { ...note, content, deckId: null, deckTitle: null });

    expect(told).not.toHaveProperty('linksToNoNote');
    expect(getDocument(db, userId!, told.id as string)?.content).toBe(content);
  });

  it('says what changed in a note, with its deck and tags as they are now', async () => {
    const deckId = seedDeck('Immunology');
    const id = seedNote({ title: 'Cells', tags: ['old'], topicId: deckId });

    expect(await applied('update_note', { id, title: 'Cells', addTags: ['new', 'old'], removeTags: ['gone'] })).toEqual({
      title: 'Cells',
      changed: ['tags'],
      deck: 'Immunology',
      tags: ['old', 'new'],
    });
  });

  it('names the deck notes were moved to, and each note that was not moved', async () => {
    const deckId = seedDeck('Immunology');
    const moves = seedNote({ title: 'Moves' });
    const stays = seedNote({ title: 'Stays', topicId: deckId });

    expect(await applied('move_note', { noteIds: [moves, moves, stays, 'n404'], deckId })).toEqual({
      deck: 'Immunology',
      moved: 1,
      alreadyThere: ['Stays'],
      notFound: ['n404'],
    });
  });

  it('names each note a bulk change left as it was', async () => {
    const changes = seedNote({ title: 'Changes' });
    const same = seedNote({ title: 'Same', tags: ['cells'] });

    expect(await applied('bulk_update_notes', { noteIds: [changes, same, 'n404'], addTags: ['cells'] })).toEqual({
      updated: 1,
      alreadySo: ['Same'],
      notFound: ['n404'],
    });
  });

  it('names the topic a new deck is in', async () => {
    const topicId = seed({ contentType: 'topic', title: 'Medicine' });

    expect(await applied('create_deck', { title: 'Immunology', topicId })).toMatchObject({ title: 'Immunology', topic: 'Medicine' });
  });

  it.each(['archive_note', 'delete_note'])('names the note %s changed, not the one the model named', async (name) => {
    const id = seedNote({ title: 'Actual note' });

    expect(await applied(name, { id, title: 'The actual note on cells' })).toMatchObject({ title: 'Actual note' });
  });
});

describe('an approved change with nothing left to do by then', () => {
  it.each([
    ['update_note', { id: 'cells', addTags: ['cells'] }, { tags: ['cells'] }],
    ['archive_note', { id: 'cells' }, { isArchived: true }],
  ])('leaves the note untouched, and is not marked as made (%s)', async (name, args, meanwhile) => {
    const id = seedNote({ id: 'cells', title: 'Cells', tags: [] });
    const threadId = await startThread();
    const action = await propose(threadId, name, args);
    updateDocument(db, userId!, id, meanwhile);
    const before = stored(id);

    await agent.resume(threadId, { approvedActions: [action!] });

    expect(stored(id)).toEqual(before);
    expect(await agent.threadHistory(threadId)).toContainEqual(expect.objectContaining({ role: 'operation-result', unchanged: true }));
  });
});

describe('a change that would do nothing', () => {
  it.each([
    ['update_note', { id: 'n404', addTags: ['cells'] }],
    ['archive_note', { id: 'n404' }],
    ['delete_note', { id: 'n404' }],
    ['move_note', { noteIds: ['n404'], deckId: 'deck' }],
    ['bulk_update_notes', { noteIds: ['n404', 'n405'], addTags: ['cells'] }],
    ['move_note', { noteIds: ['cells'], deckId: 'no-deck' }],
    ['create_note', { ...note, deckId: 'no-deck', deckTitle: null }],
    ['create_deck', { title: 'Tides', topicId: 'no-topic' }],
  ])('for want of what it names is not put to the user, and the model is told (%s %j)', async (name, args) => {
    seedDeck('Immunology', { id: 'deck' });
    seedNote({ id: 'cells', title: 'Cells' });

    expect(await propose(await startThread(), name, args)).toBeUndefined();

    expect(answers()).toEqual([expect.stringMatching(/Nothing was put to the user.*(n404|no-deck|no-topic)/s)]);
  });

  it.each([
    ['update_note', { id: 'cells', title: 'Cells', addTags: ['cells'] }],
    ['archive_note', { id: 'cells' }],
    ['move_note', { noteIds: ['cells'], deckId: 'deck' }],
    ['bulk_update_notes', { noteIds: ['cells'], addTags: ['cells'], isArchived: true }],
  ])('as the note is so already is not put to the user, and the model is told (%s)', async (name, args) => {
    seedDeck('Immunology', { id: 'deck' });
    const id = seedNote({ id: 'cells', title: 'Cells', tags: ['cells'], topicId: 'deck', isArchived: true });
    const before = stored(id);

    expect(await propose(await startThread(), name, args)).toBeUndefined();

    expect(answers()).toEqual([expect.stringMatching(/Nothing was put to the user.*Cells/s)]);
    expect(stored(id)).toEqual(before);
  });
});

describe('the review of a change to several notes', () => {
  it.each([
    ['move_note', { deckId: 'deck' }],
    ['bulk_update_notes', { addTags: ['cells'] }],
  ])('says one wasn’t found without its id, and tells the model which (%s)', async (name, args) => {
    seedDeck('Immunology', { id: 'deck' });
    const threadId = await startThread();

    const action = await propose(threadId, name, { ...args, noteIds: [seedNote({ title: 'Cells' }), 'n404'] });

    expect(action!.payload!.list).toEqual([{ title: 'Cells' }, { title: 'A note that wasn’t found' }]);
    expect(JSON.stringify(action)).not.toContain('n404');
    await agent.resume(threadId, { approvedActions: [action!] });
    expect(JSON.parse(answers()[0]!)).toMatchObject({ notFound: ['n404'] });
  });

  it('names a note that has no title without its id', async () => {
    const id = seedNote({ title: undefined });

    const action = await propose(await startThread(), 'bulk_update_notes', { noteIds: [id], addTags: ['cells'] });

    expect(action!.payload).toMatchObject({ count: 1, list: [{ title: 'Untitled note' }] });
  });
});

describe('changes an earlier release left waiting', () => {
  // An earlier release kept no reviews in the thread.
  function dropReviews(threadId: string) {
    const { type, data } = JSON.parse(stored(threadId)!.checkpoint) as { type: string; data: number[] };
    const checkpoint = JSON.parse(new TextDecoder().decode(Uint8Array.from(data)));
    delete checkpoint.channel_values.pendingReview;
    updateDocument(db, userId!, threadId, { checkpoint: JSON.stringify({ type, data: Array.from(new TextEncoder().encode(JSON.stringify(checkpoint))) }) });
  }

  async function waiting() {
    const topicId = seed({ contentType: 'topic', title: 'Science' });
    const id = seedNote({ title: 'Kept' });
    const threadId = await startThread();
    reply(STREAM, streamReply({
      toolCalls: [
        { id: 'call_1', name: 'create_deck', arguments: JSON.stringify({ title: 'Tides', topicId }) },
        { id: 'call_2', name: 'delete_note', arguments: JSON.stringify({ id }) },
      ],
    }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
    if (review?.type !== 'operation-review') throw new Error('Expected a review');
    dropReviews(threadId);
    const [first, second] = review.plans!.map((plan) => plan.actions);
    const approveOnly = (which: 'first' | 'second') => ({ approvedActions: which === 'first' ? first! : [], later: [{ approvedActions: which === 'second' ? second! : [] }] });
    reply(STREAM, streamReply({ content: 'Done.' }));
    return { id, threadId, approveOnly };
  }

  it('are made when approved before a question of the same turn, once that is answered', async () => {
    const id = seedNote({ title: 'Kept', tags: [] });
    const threadId = await startThread();
    reply(STREAM, streamReply({
      toolCalls: [
        { id: 'call_1', name: 'update_note', arguments: JSON.stringify({ id, addTags: ['tides'] }) },
        { id: 'call_2', name: 'ask_user', arguments: JSON.stringify({ question: 'Which deck?' }) },
      ],
    }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
    await agent.resume(threadId, { approvedActions: review?.type === 'operation-review' ? review.value.actions : [] });
    dropReviews(threadId);
    reply(STREAM, streamReply({ content: 'Done.' }));

    await agent.resume(threadId, ['Science'], { question: await agent.pendingQuestion(threadId) });

    expect(stored(id)).toMatchObject({ tags: ['tides'] });
  });

  it('are made when approved', async () => {
    const { id, threadId, approveOnly } = await waiting();

    await agent.resume(threadId, approveOnly('second'));

    expect(stored(id)).toMatchObject({ _deleted: true });
    expect(await storage.read('decks', userId!)).toEqual([]);
  });

  it('are none of them made when they no longer match what the user was shown', async () => {
    const { id, threadId, approveOnly } = await waiting();
    seedDeck('Tides');

    await agent.resume(threadId, approveOnly('first'));

    expect(stored(id)).toMatchObject({ _deleted: false });
    expect(await storage.read('decks', userId!)).toHaveLength(1);
    expect(answers()).toEqual([expect.stringMatching(/^Tool error/), expect.stringMatching(/^Tool error/)]);
  });
});

describe('changes in one turn to the same note', () => {
  const update = (id: string, args: Record<string, unknown>) => ({ id, name: 'update_note', arguments: JSON.stringify(args) });

  it('are each shown as they follow the one before, and made as shown', async () => {
    const id = seedNote({ title: 'Cells', tags: ['exam'] });
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [update('call_1', { id, removeTags: ['exam'] }), update('call_2', { id, addTags: ['exam'] })] }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
    if (review?.type !== 'operation-review') throw new Error('Expected a review');

    expect(review.plans!.map((plan) => plan.actions[0]!.payload)).toMatchObject([{ removeTags: ['exam'] }, { addTags: ['exam'] }]);

    reply(STREAM, streamReply({ content: 'Done.' }));
    await agent.resume(threadId, { approvedActions: review.plans![0]!.actions, later: [{ approvedActions: [] }] });
    expect(stored(id)!.tags).toEqual([]);
  });
});

describe('a turn that renames a note twice', () => {
  const update = (id: string, args: Record<string, unknown>) => ({ id, name: 'update_note', arguments: JSON.stringify(args) });

  /** The turn's card, with each change as ticked and its title as edited, and the turn applied from it. */
  async function card(changes: Record<string, unknown>[], choices: { ticked?: boolean; title?: string }[], meanwhile = () => {}) {
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: changes.map((args, i) => update(`call_${i}`, { id: 'naps', ...args })) }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
    if (review?.type !== 'operation-review') throw new Error('Expected a review');
    const drafts = Object.fromEntries(choices.flatMap(({ title }, at) => (title === undefined ? [] : [[at, { title, content: '' }]])));
    const shown = chosenChanges(review.plans!, (at) => choices[at]?.ticked ?? true, drafts);
    const lines = shown.map(({ actions }) => changeLines.update_note!(actions[0]!).detail);
    const count = shown.filter(({ chosen }) => chosen.length > 0).length;
    meanwhile();
    reply(STREAM, streamReply({ content: 'Done.' }));
    const [first, ...later] = shown.map(({ chosen }) => ({ approvedActions: chosen }));
    await agent.resume(threadId, { ...first!, later });
    const made = (await agent.threadHistory(threadId)).flatMap((message) =>
      message.role === 'operation-result' && message.approved && !message.unchanged ? [changeLines.update_note!(message.plan.actions[0]!).detail] : [],
    );
    return { lines, count, made };
  }

  beforeEach(() => void seedNote({ id: 'naps', title: 'Naps', tags: [] }));

  const power = { title: 'Power naps' };
  const short = { title: 'Short naps' };
  const back = { title: 'Naps', addTags: ['rest'] };

  it.each<[string, Record<string, unknown>[], { ticked?: boolean; title?: string }[], string[], number, string]>([
    ['the second puts the title back', [power, back], [], ['Rename to “Power naps”', 'Rename to “Naps” · Add #rest'], 2, 'Naps'],
    ['the user puts the second title back', [power, short], [{}, { title: 'Naps' }], ['Rename to “Power naps”', 'Rename to “Naps”'], 2, 'Naps'],
    ['the user puts the second back and unticks the first', [power, short], [{ ticked: false }, { title: 'Naps' }], ['Rename to “Power naps”', 'Nothing to change'], 0, 'Naps'],
    ['the user puts both back', [power, short], [{ title: 'Naps' }, { title: 'Naps' }], ['Nothing to change', 'Nothing to change'], 0, 'Naps'],
    ['the user gives the second the first’s title', [power, short], [{}, { title: 'Power naps' }], ['Rename to “Power naps”', 'Nothing to change'], 1, 'Power naps'],
    ['the user unticks the first', [power, back], [{ ticked: false }], ['Rename to “Power naps”', 'Add #rest'], 1, 'Naps'],
  ])('shows, counts and makes only the renames that change it, when %s', async (_, changes, choices, lines, count, title) => {
    const told = await card(changes, choices);

    expect(told).toMatchObject({ lines, count });
    expect(told.made).toEqual(lines.filter((line, at) => line !== 'Nothing to change' && (choices[at]?.ticked ?? true)));
    expect(stored('naps')).toMatchObject({ title });
  });

  it.each([
    ['once', [{ ...power, addTags: ['rest'] }], [{ title: 'Naps' }]],
    ['after an unticked rename', [power, { ...short, addTags: ['rest'] }], [{ ticked: false }, { title: 'Naps' }]],
  ])('leaves a title the user put back alone, though the note was renamed elsewhere as it waited (%s)', async (_, changes, choices) => {
    const { lines } = await card(changes, choices, () => void updateDocument(db, userId!, 'naps', { title: 'Siestas' }));

    expect(lines.at(-1)).toBe('Add #rest');
    expect(JSON.parse(answers().at(-1)!)).toEqual({ title: 'Siestas', changed: ['tags'], deck: expect.any(String), tags: ['rest'] });
    expect(stored('naps')).toMatchObject({ title: 'Siestas', tags: ['rest'] });
  });

  it('counts no rename to none of a note with no title', async () => {
    updateDocument(db, userId!, 'naps', { title: '' });

    expect(await card([power], [{ title: '' }])).toMatchObject({ lines: ['Nothing to change'], count: 0 });
  });
});

describe('a change to a note the same turn renames', () => {
  it.each([
    ['delete_note', (id: string) => ({ id })],
    ['archive_note', (id: string) => ({ id })],
    ['update_note', (id: string) => ({ id, addTags: ['new'] })],
    ['bulk_update_notes', (id: string) => ({ noteIds: [id], addTags: ['new'] })],
    ['move_note', (id: string) => ({ noteIds: [id], deckId: 'deck' })],
  ])('names the note as the user has it now (%s)', async (name, args) => {
    seedDeck('Immunology', { id: 'deck' });
    seedNote({ title: 'B' });
    const id = seedNote({ title: 'A' });
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_0', name: 'get_notes_by_id', arguments: JSON.stringify({ noteId: id }) }] }));
    reply(STREAM, streamReply({
      toolCalls: [
        { id: 'call_1', name: 'update_note', arguments: JSON.stringify({ id, title: 'B', content: 'Rewritten.' }) },
        { id: 'call_2', name, arguments: JSON.stringify(args(id)) },
      ],
    }));
    let review: InterruptPayload | undefined;

    await agent.sendMessage('Do it', await startThread(), { onInterrupt: (payload) => (review = payload) });

    const action = review?.type === 'operation-review' ? review.plans![1]!.actions[0]! : undefined;
    expect(action!.label).toBe('A');
    expect(JSON.stringify(action)).not.toMatch(/"B"|Rewritten/);
  });
});

describe('a change that would do nothing after another of its turn', () => {
  async function declineFirst(...calls: [string, Record<string, unknown>][]) {
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: calls.map(([name, args], i) => ({ id: `call_${i + 1}`, name, arguments: JSON.stringify(args) })) }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
    if (review?.type !== 'operation-review') throw new Error('Expected a review');
    expect(review.plans!.map((plan) => plan.actions[0]!.type)).toEqual([calls[0]![0]]);
    reply(STREAM, streamReply({ content: 'Done.' }));
    await agent.resume(threadId, { approvedActions: [] });
    return answers()[1]!;
  }

  it.each<[string, (id: string) => [string, Record<string, unknown>][]]>([
    ['the same move', (id) => [['move_note', { noteIds: [id], deckId: 'deck' }], ['move_note', { noteIds: [id], deckId: 'deck' }]]],
    ['archived twice', (id) => [['archive_note', { id }], ['archive_note', { id }]]],
    ['renamed once deleted', (id) => [['delete_note', { id }], ['update_note', { id, title: 'New' }]]],
  ])('is not put to the user, and the model is told the other may not be made (%s)', async (_, calls) => {
    seedDeck('Immunology', { id: 'deck' });
    const id = seedNote({ title: 'Cells' });

    expect(await declineFirst(...calls(id))).toMatch(/Nothing was put to the user.*other changes made, which the user can still decline/s);

    expect(stored(id)).toMatchObject({ title: 'Cells', topicId: null, _deleted: false, isArchived: false });
  });

  it('for want of a note still names that note to the model', async () => {
    const id = seedNote({ title: 'Cells' });

    expect(await declineFirst(['update_note', { id, title: 'New' }], ['bulk_update_notes', { noteIds: ['n404'], addTags: ['cells'] }])).toContain('"notFound":["n404"]');
  });
});

describe('the review of a change', () => {
  it('shows no new title or text for a note that has them already', async () => {
    const id = seedNote({ title: 'Cells', content: 'Units of life.' });

    const { payload } = (await propose(await startThread(), 'update_note', { id, title: 'Cells', content: 'Units of life.', addTags: ['new'] }))!;

    expect(payload).toEqual({ id, noteTitle: 'Cells', addTags: ['new'] });
  });

  it('counts only the notes a move would move', async () => {
    const deckId = seedDeck('Immunology');
    const noteIds = [seedNote({ title: 'Moves' }), seedNote({ title: 'Stays', topicId: deckId }), 'n404'];

    expect((await propose(await startThread(), 'move_note', { noteIds, deckId }))!.payload).toMatchObject({ count: 1, notes: 'Moves' });
  });

  it('counts only the notes a bulk change would change, and marks those already so', async () => {
    const noteIds = [seedNote({ title: 'Changes' }), seedNote({ title: 'Same', tags: ['cells'] })];

    const { payload } = (await propose(await startThread(), 'bulk_update_notes', { noteIds, addTags: ['cells'] }))!;

    expect(payload).toMatchObject({ count: 1, notes: 'Changes', list: [{ title: 'Changes' }, { title: 'Same', stays: true }] });
  });

  it('shows only the tags an update would add or remove', async () => {
    const id = seedNote({ title: 'Cells', tags: ['old'] });

    const { payload } = (await propose(await startThread(), 'update_note', { id, addTags: ['old', 'new'], removeTags: ['gone'] }))!;

    expect(payload).toMatchObject({ addTags: ['new'] });
    expect(payload).not.toHaveProperty('removeTags');
  });

  it('shows a link to a note that is not there as one to no note, as it would be saved', async () => {
    const id = seedNote({ content: 'Kept [[gone|Old link]].' });

    const { payload } = (await propose(await startThread(), 'update_note', { id, content: 'Kept [[gone|Old link]]. See [[n404|Spleen]].' }))!;

    expect(payload!.content).toBe('Kept [[gone|Old link]]. See [[Spleen]].');
  });
});

describe('what the model is told of a draft', () => {
  const card = { front: 'What do dendritic cells do?', back: 'Present antigens' };

  async function drafted(args: Record<string, unknown>) {
    const drafting = createStudyAgent(context, { drafting: true });
    const threadId = await startThread();
    reply(STREAM, toolCall('draft_note', { ...note, flashcard: card, subject: 'Immunology', deckSubject: null, deckFits: typeof args.deckId === 'string', ...args }));
    reply(STREAM, streamReply({ content: 'Drafted.' }));
    await drafting.sendMessage('Add dendritic cells', threadId);
    const history = await drafting.threadHistory(threadId);
    const draft = history.flatMap((message) => (message.role === 'assistant' ? (message.drafts ?? []) : []))[0];
    return { drafting, threadId, draft, told: answers()[0]! };
  }

  it('names its deck, or says it has none', async () => {
    const deckId = seedDeck('Immunology');

    expect(JSON.parse((await drafted({ deckId })).told).deck).toBe('Immunology');
    expect(JSON.parse((await drafted({ deckId: null })).told).deck).toMatch(/no deck/);
    expect(JSON.parse((await drafted({ deckId: 'no-such-deck' })).told).deck).toMatch(/no deck/);
  });

  it('is asked which deck when it leaves it out', async () => {
    const { draft, told } = await drafted({});

    expect(told).toMatch(/^Tool error: .*deckId/s);
    expect(draft).toBeUndefined();
  });

  it('names the tags left out, and keeps links as their text', async () => {
    seedNote({ tags: ['cells'] });

    const { draft, told } = await drafted({ deckId: null, tags: ['cells', 'exam'], content: 'See [[n404|Spleen]].' });

    expect(JSON.parse(told).tagsLeftOut).toEqual(['exam']);
    expect(draft).toEqual({ id: expect.any(String), ...note, content: 'See Spleen.', deckId: null, tags: ['cells'], flashcard: { ...card, hint: '' }, status: 'drafted' });
  });

  it('says the deck and title it was saved with, as the user may have changed them', async () => {
    const { drafting, threadId, draft } = await drafted({ deckId: null });
    reply(STREAM, streamReply({ content: 'Yes.' }));

    await drafting.markDraft(threadId, draft!.id, { status: 'saved', noteId: 'n1' }, { title: 'Dendritic', deck: 'Immunology' });
    await drafting.sendMessage('Is it in a deck?', threadId);

    expect(ai.sent.at(-1)!.body.messages.at(-2)!.content).toMatch(/saved it as the note "Dendritic" in the deck "Immunology"/);
    const [marked] = (await drafting.threadHistory(threadId)).flatMap((message) => (message.role === 'assistant' ? (message.drafts ?? []) : []));
    expect(marked).toMatchObject({ status: 'saved', noteId: 'n1' });
  });
});
