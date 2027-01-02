// @vitest-environment node
import { schedulingSettings } from '@memorylab/core';
import { deleteDocument, editNote, keepDraft, noteConnections, rewriteDraft, saveConnection, saveRating, syncContent, updateDocument, type Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import { contentServer, serverRequest, type ContentServer } from '@memorylab/storage/test/contentServer';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { undoStudyAiChanges, type AppliedBatch } from './changes';
import { createStudyAgent } from './agent';
import { generatingReply, streamReply } from './test/fakeAiEndpoint';
import { agent, ai, context, db, reply, seedDeck, seedNote, startThread, storage, stored, useAgentHarness, userId } from './test/harness';
import type { InterruptPayload, OperationDecision } from './types';

useAgentHarness();

const STREAM = '/ai/completion/stream';

type Call = [name: string, args: Record<string, unknown>];
type Review = Extract<InterruptPayload, { type: 'operation-review' }>;

const toolCalls = (calls: Call[]) =>
  streamReply({ toolCalls: calls.map(([name, args], i) => ({ id: `call_${i + 1}`, name, arguments: JSON.stringify(args) })) });

async function propose(threadId: string, ...calls: Call[]): Promise<Review> {
  reply(STREAM, toolCalls(calls));
  let review: InterruptPayload | undefined;
  await agent.sendMessage('Change my notes', threadId, { onInterrupt: (payload) => (review = payload) });
  if (review?.type !== 'operation-review') throw new Error(`Expected a review, got ${JSON.stringify(review)}`);
  return review;
}

// The answer to the turn's first review, carrying the answers to the rest.
function answer(review: Review, approve: boolean[]): OperationDecision {
  const [first, ...later] = review.plans!.map((plan, i) => ({ approvedActions: approve[i] ? plan.actions : [] }));
  return { ...first!, later };
}

async function apply(threadId: string, review: Review, approve = review.plans!.map(() => true)) {
  reply(STREAM, streamReply({ content: 'Done.' }));
  let batch: AppliedBatch | undefined;
  await agent.resume(threadId, answer(review, approve), { onApplied: (applied) => (batch = applied) });
  return batch;
}

const undo = async (batch: AppliedBatch) => db.transaction((tx) => undoStudyAiChanges(tx as unknown as Database, userId!, batch.changes));

const sync = (server: ContentServer) => syncContent(db, userId!, serverRequest(() => server));

// As a full disk would, inside the write's own transaction.
function failWritesTo(id: string) {
  db.run(sql.raw(`create trigger "fail ${id}" before update on content when new.id = '${id}' begin select raise(abort, 'disk I/O error'); end`));
}

const toolAnswers = () =>
  ai.sent
    .at(-1)!
    .body.messages.filter((message) => message.role === 'tool')
    .map((message) => message.content);

function notesTitled(title: string) {
  return db
    .select({ document: schema.content.document })
    .from(schema.content)
    .where(and(eq(schema.content.userId, userId!), sql`json_extract(${schema.content.document}, '$.title') = ${title}`))
    .all()
    .map((row) => row.document);
}

describe('a turn of changes', () => {
  it('shows every change of the turn in each of its reviews', async () => {
    const a = seedNote({ title: 'Sleep' });
    const b = seedNote({ title: 'Dreams' });

    const review = await propose(await startThread(), ['update_note', { id: a, title: 'Sleep stages' }], ['archive_note', { id: b }]);

    expect(review.plans!.map((plan) => plan.description)).toEqual(['Update note', 'Archive note: "Dreams"']);
  });

  it('applies the changes answered with the first review, without asking again', async () => {
    const a = seedNote({ title: 'Sleep' });
    const b = seedNote({ title: 'Dreams' });
    const threadId = await startThread();
    const review = await propose(threadId, ['update_note', { id: a, title: 'Sleep stages' }], ['archive_note', { id: b }]);

    await apply(threadId, review, [true, false]);

    expect(stored(a)).toMatchObject({ title: 'Sleep stages' });
    expect(stored(b)).toMatchObject({ isArchived: false });
    expect(toolAnswers()).toEqual([expect.stringContaining('Sleep stages'), 'User declined.']);
    expect(await agent.pendingQuestion(threadId)).toBeUndefined();
  });

  it('changes nothing when a write fails part-way through the batch, and tells the model', async () => {
    const a = seedNote({ title: 'Sleep' });
    const b = seedNote({ title: 'Dreams' });
    failWritesTo(b);
    const threadId = await startThread();
    const review = await propose(threadId, ['update_note', { id: a, title: 'Sleep stages' }], ['update_note', { id: b, title: 'REM' }]);

    expect(await apply(threadId, review)).toBeUndefined();

    expect(stored(a)).toMatchObject({ title: 'Sleep' });
    expect(stored(b)).toMatchObject({ title: 'Dreams' });
    expect(toolAnswers()).toEqual([expect.stringContaining('Tool error'), expect.stringContaining('Tool error')]);
    const results = (await agent.threadHistory(threadId)).filter((message) => message.role === 'operation-result');
    expect(results.map((result) => result.role === 'operation-result' && result.failed)).toEqual([true, true]);
  });

  it('answers a read in the same turn as a change from the note as it was before the turn', async () => {
    const a = seedNote({ title: 'Sleep' });
    const threadId = await startThread();
    const review = await propose(threadId, ['update_note', { id: a, title: 'Sleep stages' }], ['get_notes_by_id', { noteId: a }]);

    await apply(threadId, review);

    const [, read] = toolAnswers();
    expect(read).toContain('Sleep');
    expect(read).not.toContain('Sleep stages');
  });

  it('marks an approved change its tool could not make, and applies the rest', async () => {
    const deck = seedDeck('Sleep');
    const a = seedNote({ title: 'Sleep' });
    const threadId = await startThread();
    const review = await propose(
      threadId,
      ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: deck, deckTitle: null }],
      ['update_note', { id: a, title: 'Sleep stages' }],
    );
    await storage.write('deleteDocument', userId!, deck);

    await apply(threadId, review);

    expect(stored(a)).toMatchObject({ title: 'Sleep stages' });
    const results = (await agent.threadHistory(threadId)).flatMap((message) => (message.role === 'operation-result' ? [message] : []));
    expect(results.map(({ unchanged, batch }) => ({ unchanged: !!unchanged, batch: !!batch }))).toEqual([
      { unchanged: true, batch: false },
      { unchanged: false, batch: true },
    ]);
  });

  it('pushes every change of the batch on the next sync', async () => {
    const server = contentServer(userId!);
    const deck = seedDeck('Sleep');
    const a = seedNote({ title: 'Sleep', tags: [] });
    await sync(server);
    const threadId = await startThread();
    const review = await propose(
      threadId,
      ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }],
      ['update_note', { id: a, addTags: ['sleep'] }],
      ['move_note', { noteIds: [a], deckId: deck }],
    );

    await apply(threadId, review);
    await sync(server);

    expect(server.get(a)).toMatchObject({ tags: ['sleep'], topicId: deck });
    expect(server.get(notesTitled('Spindles')[0]!.id)).toMatchObject({ content: 'Bursts in N2.', captureMethod: 'studyAi', _deleted: false });
  });

  it('answers only the review it is given for, and asks again the one the thread waits on now', async () => {
    const threadId = await startThread();
    const first = await propose(threadId, ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]);
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_9', name: 'create_note', arguments: JSON.stringify({ title: 'Dreams', content: 'In REM.', deckId: null, deckTitle: null }) }] }));
    let next: InterruptPayload | undefined;
    await agent.resume(threadId, answer(first, [true]), { question: first, onInterrupt: (payload) => (next = payload) });

    reply(STREAM, streamReply({ content: 'Done.' }));
    let asked: InterruptPayload | undefined;
    await agent.resume(threadId, answer(first, [true]), { question: first, onInterrupt: (payload) => (asked = payload) });

    expect(asked).toEqual(next);
    expect(await agent.pendingQuestion(threadId)).toEqual(next);
    expect(notesTitled('Spindles')).toHaveLength(1);
    expect(notesTitled('Dreams')).toHaveLength(0);
    expect(ai.sent).toHaveLength(2);
  });

  it('runs nothing for an answer to a review once the thread waits on no question', async () => {
    const threadId = await startThread();
    const first = await propose(threadId, ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]);
    reply(STREAM, generatingReply('Created'));
    await agent.resume(threadId, answer(first, [true]), { question: first, onToken: () => agent.abort() });
    reply(STREAM, streamReply({ content: 'Done.' }));
    const sent = ai.sent.length;

    const stale = await agent.resume(threadId, answer(first, [true]), { question: first });

    expect(stale).toBe('');
    expect(ai.sent).toHaveLength(sent);
    expect(notesTitled('Spindles')).toHaveLength(1);
  });

  it('applies nothing when stopped as the answer is sent', async () => {
    const threadId = await startThread();
    const first = await propose(threadId, ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]);
    reply(STREAM, streamReply({ content: 'Created.' }));

    const answering = agent.resume(threadId, answer(first, [true]), { question: first });
    agent.abort();

    expect(await answering).toBe('');
    expect(notesTitled('Spindles')).toHaveLength(0);
    expect(await agent.pendingQuestion(threadId)).toEqual(first);
  });

  it('applies a change once when the same answer is sent twice', async () => {
    const threadId = await startThread();
    const review = await propose(threadId, ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]);

    await apply(threadId, review);
    await apply(threadId, review);

    expect(notesTitled('Spindles')).toHaveLength(1);
  });

  it('offers the model only the write tools it is given', async () => {
    const limited = createStudyAgent(context, { writes: ['create_note'] });
    reply(STREAM, streamReply({ content: 'Hello.' }));

    await limited.sendMessage('Hi', await limited.createThread('Chat'));

    const offered = ai.sent[0]!.body.tools!.map((tool) => tool.name);
    expect(offered).toContain('create_note');
    expect(offered).not.toContain('update_note');
    expect(offered).toContain('search_notes');
  });
});

describe('Undo', () => {
  it('restores what each change replaced, and the next sync sends the originals to the server', async () => {
    const server = contentServer(userId!);
    const deck = seedDeck('Sleep');
    const a = seedNote({ title: 'Sleep', tags: ['rest'] });
    const b = seedNote({ title: 'Dreams' });
    const c = seedNote({ title: 'Naps' });
    await sync(server);
    const threadId = await startThread();
    const review = await propose(
      threadId,
      ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }],
      ['update_note', { id: a, title: 'Sleep stages', addTags: ['sleep'] }],
      ['move_note', { noteIds: [a], deckId: deck }],
      ['archive_note', { id: b }],
      ['delete_note', { id: c }],
    );
    const batch = await apply(threadId, review);
    await sync(server);
    const created = notesTitled('Spindles')[0]!.id;
    expect(server.get(a)).toMatchObject({ title: 'Sleep stages', topicId: deck });

    expect(await undo(batch!)).toEqual({ kept: 0 });
    await sync(server);

    expect(server.get(a)).toMatchObject({ title: 'Sleep', tags: ['rest'], topicId: null });
    expect(server.get(b)).toMatchObject({ isArchived: false });
    expect(server.get(c)).toMatchObject({ _deleted: false });
    expect(server.get(created)).toMatchObject({ _deleted: true });
  });

  it('leaves a field a sync has changed since, counts it, and restores the rest', async () => {
    const server = contentServer(userId!);
    const a = seedNote({ title: 'Sleep', tags: ['rest'] });
    const b = seedNote({ title: 'Dreams' });
    await sync(server);
    const threadId = await startThread();
    const review = await propose(
      threadId,
      ['update_note', { id: a, title: 'Sleep stages', addTags: ['sleep'] }],
      ['update_note', { id: b, title: 'REM' }],
    );
    const batch = await apply(threadId, review);
    await sync(server);
    server.save({ id: a, title: 'Sleep, from the phone', updatedAt: Date.now() + 1000 });
    await sync(server);

    expect(await undo(batch!)).toEqual({ kept: 1 });

    expect(stored(a)).toMatchObject({ title: 'Sleep, from the phone', tags: ['rest'] });
    expect(stored(b)).toMatchObject({ title: 'Dreams' });
  });

  it('keeps a note it created that has been edited since', async () => {
    const threadId = await startThread();
    const review = await propose(threadId, ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]);
    const batch = await apply(threadId, review);
    const created = notesTitled('Spindles')[0]!.id;
    editNote(db, userId!, created, { title: 'Spindles', content: 'Bursts in N2, 11–16 Hz.' });

    expect(await undo(batch!)).toEqual({ kept: 1 });

    expect(stored(created)).toMatchObject({ content: 'Bursts in N2, 11–16 Hz.', _deleted: false });
  });

  it('deletes a note it created that was only given a draft of a card, and keeps one whose draft was edited', async () => {
    const threadId = await startThread();
    const review = await propose(
      threadId,
      ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }],
      ['create_note', { title: 'Slow waves', content: 'Deep sleep.', deckId: null, deckTitle: null }],
    );
    const batch = await apply(threadId, review);
    const [drafted, edited] = [notesTitled('Spindles')[0]!.id, notesTitled('Slow waves')[0]!.id];
    const flashcard = { front: 'When do spindles come?', back: 'In N2', hint: '' };
    keepDraft(db, userId!, drafted, { title: 'Spindles', content: 'Bursts in N2.' }, { flashcard });
    keepDraft(db, userId!, edited, { title: 'Slow waves', content: 'Deep sleep.' }, { flashcard });
    updateDocument(db, userId!, edited, { flashcard: { ...flashcard, front: 'When do slow waves come?' } });

    expect(await undo(batch!)).toEqual({ kept: 1 });

    expect(stored(drafted)).toMatchObject({ _deleted: true });
    expect(stored(edited)).toMatchObject({ _deleted: false });
  });

  it('deletes a note it created whose drafted card was only rewritten by the AI', async () => {
    const threadId = await startThread();
    const review = await propose(threadId, ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]);
    const batch = await apply(threadId, review);
    const { id } = notesTitled('Spindles')[0]!;
    keepDraft(db, userId!, id, { title: 'Spindles', content: 'Bursts in N2.' }, { flashcard: { front: 'When do spindles come?', back: 'In N2', hint: '' } });
    rewriteDraft(db, userId!, id, { flashcard: { front: 'Which stage has spindles?', back: 'N2', hint: '' } });

    expect(await undo(batch!)).toEqual({ kept: 0 });

    expect(stored(id)).toMatchObject({ _deleted: true });
  });

  it('deletes a note it created that was only saved again as it was, or archived and restored', async () => {
    const threadId = await startThread();
    const review = await propose(
      threadId,
      ['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }],
      ['create_note', { title: 'Slow waves', content: 'Deep sleep.', deckId: null, deckTitle: null }],
    );
    const batch = await apply(threadId, review);
    const [saved, restored] = [notesTitled('Spindles')[0]!.id, notesTitled('Slow waves')[0]!.id];
    editNote(db, userId!, saved, { title: 'Spindles', content: 'Bursts in N2.' });
    updateDocument(db, userId!, restored, { isArchived: true });
    updateDocument(db, userId!, restored, { isArchived: false });

    expect(await undo(batch!)).toEqual({ kept: 0 });

    expect(stored(saved)).toMatchObject({ _deleted: true });
    expect(stored(restored)).toMatchObject({ _deleted: true });
  });

  it('counts no newer edit on a note only rated since', async () => {
    const a = seedNote({ title: 'Sleep' });
    const threadId = await startThread();
    const review = await propose(threadId, ['archive_note', { id: a }]);
    const batch = await apply(threadId, review);
    saveRating(db, userId!, a, 'Easy', { kind: 'recall' }, schedulingSettings(), new Date(Date.now() + 1000));

    expect(await undo(batch!)).toEqual({ kept: 0 });

    expect(stored(a)).toMatchObject({ isArchived: false });
  });

  it('changes nothing when a write fails part-way through', async () => {
    const a = seedNote({ title: 'Sleep' });
    const b = seedNote({ title: 'Dreams' });
    const threadId = await startThread();
    const review = await propose(threadId, ['update_note', { id: a, title: 'Sleep stages' }], ['update_note', { id: b, title: 'REM' }]);
    const batch = await apply(threadId, review);
    failWritesTo(b);

    await expect(undo(batch!)).rejects.toThrow();

    expect(stored(a)).toMatchObject({ title: 'Sleep stages' });
  });
});

describe('a deleted note’s connections', () => {
  const words = {
    relation: 'causes',
    reason: 'Dreams come mostly in REM.',
    fromQuestion: 'Which stage brings most dreams?',
    toQuestion: 'What does REM bring?',
  } as const;

  // As the content API does once a note's deletion arrives: it leaves updatedAt as it was.
  function disconnectOnServer(server: ContentServer, ...ids: string[]) {
    for (const id of ids) server.save({ id, _deleted: true });
  }

  /** A note connected by the person and by the AI, and one connection removed, all on the server. */
  async function connectedNote() {
    const server = contentServer(userId!);
    const [sleep, dreams, naps, rest] = ['Sleep', 'Dreams', 'Naps', 'Rest'].map((title) => seedNote({ title }));
    const made = [
      saveConnection(db, userId!, { ...words, fromNoteId: sleep!, toNoteId: dreams! }),
      saveConnection(db, userId!, { fromNoteId: naps!, toNoteId: sleep!, relation: 'partOf', reason: 'A nap is short.', madeBy: 'ai', model: 'gpt-5-mini', confidence: 0.95 }),
      saveConnection(db, userId!, { fromNoteId: sleep!, toNoteId: rest!, state: 'removed' }),
    ];
    await sync(server);
    return { server, sleep: sleep!, dreams: dreams!, made, ids: made.map((each) => each.id) };
  }

  async function deleteNote(id: string) {
    const threadId = await startThread();
    return (await apply(threadId, await propose(threadId, ['delete_note', { id }])))!;
  }

  const asMade = ({ updatedAt: _, ...rest }: Record<string, unknown>) => expect.objectContaining(rest);

  it('come back with it on Undo, on this device and on a server that had deleted them', async () => {
    const { server, sleep, made, ids } = await connectedNote();
    const batch = await deleteNote(sleep);
    await sync(server);
    disconnectOnServer(server, ...ids);
    await sync(server);

    expect(await undo(batch)).toEqual({ kept: 0 });
    await sync(server);

    expect(server.get(sleep)).toMatchObject({ _deleted: false });
    expect(ids.map((id) => server.get(id))).toEqual(made.map(asMade));
    await sync(server);
    expect(ids.map(stored)).toEqual(made.map(asMade));
  });

  it('come back when the server deletes them before this device hears of it', async () => {
    const { server, sleep, made, ids } = await connectedNote();
    const batch = await deleteNote(sleep);
    await sync(server);
    disconnectOnServer(server, ...ids);

    await undo(batch);
    await sync(server);

    expect(ids.map((id) => server.get(id))).toEqual(made.map(asMade));
    expect(ids.map(stored)).toEqual(made.map(asMade));
  });

  it('are kept when its deletion loses to an edit made on another device', async () => {
    const { server, sleep, made, ids } = await connectedNote();
    await deleteNote(sleep);
    server.save({ id: sleep, title: 'Sleep, from the phone', updatedAt: Date.now() + 1000 });

    await sync(server);

    expect(stored(sleep)).toMatchObject({ title: 'Sleep, from the phone', _deleted: false });
    expect(ids.map((id) => server.get(id))).toEqual(made.map(asMade));
    expect(ids.map(stored)).toEqual(made.map(asMade));
  });

  it.each([true, false])('come back on Undo as another device has changed them since (heard of: %s)', async (heard) => {
    const { server, sleep, ids } = await connectedNote();
    const batch = await deleteNote(sleep);
    const edited = Date.now() + 5;
    server.save({ id: ids[0]!, state: 'removed', updatedAt: edited });
    server.save({ id: ids[1]!, reason: 'A nap is light sleep.', updatedAt: edited });
    await vi.waitUntil(() => Date.now() > edited);
    if (heard) {
      await sync(server);
      disconnectOnServer(server, ...ids);
      await sync(server);
    }

    await undo(batch);
    await sync(server);

    const expected = [{ state: 'removed' }, { state: 'applied', reason: 'A nap is light sleep.' }].map((fields) => expect.objectContaining({ ...fields, _deleted: false }));
    expect(ids.slice(0, 2).map((id) => server.get(id))).toEqual(expected);
    expect(ids.slice(0, 2).map(stored)).toEqual(expected);
  });

  it('stay deleted on Undo while the note at the other end is deleted, and come back with that one', async () => {
    const { server, sleep, dreams, ids } = await connectedNote();
    const first = await deleteNote(sleep);
    const second = await deleteNote(dreams);
    await sync(server);
    disconnectOnServer(server, ...ids);
    await sync(server);

    await undo(first);
    expect(noteConnections(db, userId!, sleep).map((each) => each.id).sort()).toEqual([ids[1], ids[2]].sort());

    await undo(second);
    await sync(server);
    expect(server.get(ids[0]!)).toMatchObject({ ...words, _deleted: false });
  });

  it('come back when both of a connection’s notes were deleted in one turn', async () => {
    const { server, sleep, dreams, ids } = await connectedNote();
    const threadId = await startThread();
    const batch = await apply(threadId, await propose(threadId, ['delete_note', { id: sleep }], ['delete_note', { id: dreams }]));
    await sync(server);
    disconnectOnServer(server, ...ids);
    await sync(server);

    await undo(batch!);

    expect(noteConnections(db, userId!, dreams)).toEqual([expect.objectContaining({ id: ids[0], ...words })]);
  });

  it('are left alone by Undo of another change to it', async () => {
    const { sleep, dreams, ids } = await connectedNote();
    const threadId = await startThread();
    const batch = await apply(threadId, await propose(threadId, ['update_note', { id: sleep, title: 'Sleep stages' }]));
    deleteDocument(db, userId!, ids[0]!);

    await undo(batch!);

    expect(noteConnections(db, userId!, dreams)).toEqual([]);
  });
});
