// @vitest-environment node
import { getDocument, syncContent } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import { contentServer, serverRequest } from '@memorylab/storage/test/contentServer';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createStudyAgent } from './agent';
import { streamReply } from './test/fakeAiEndpoint';
import {
  agent,
  ai,
  context,
  db,
  invoke,
  newUser,
  reply,
  seed,
  seedDeck,
  seedDeckOfAnotherUser,
  seedNote,
  seedNoteOfAnotherUser,
  signIn,
  startThread,
  stored,
  useAgentHarness,
  userId,
} from './test/harness';
import type { InterruptPayload, OperationPlan } from './types';

useAgentHarness();

function expectUntouched(id: string) {
  expect(stored(id)).toMatchObject({ title: 'Theirs', content: 'Their content.', isArchived: false, _deleted: false });
}

function documentsOfUser(contentType: string) {
  return db
    .select({ document: schema.content.document })
    .from(schema.content)
    .where(eq(schema.content.userId, userId!))
    .all()
    .map((row) => row.document)
    .filter((doc) => doc.contentType === contentType);
}

const notesOfUser = () => documentsOfUser('note');

const seedTopic = (title: string) => seed({ contentType: 'topic', title });

async function proposal(threadId: string, name: string, args: Record<string, unknown>) {
  reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name, arguments: JSON.stringify(args) }] }));
  let review: InterruptPayload | undefined;
  await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });
  return review!;
}

const actionsOf = (review: InterruptPayload) => (review.value as OperationPlan).actions;

describe('createTopic', () => {
  it('stores a topic owned by the current user under the id it returns', async () => {
    const { id, title } = JSON.parse(await invoke('create_topic', { title: 'Cloud Computing' }));

    expect(title).toBe('Cloud Computing');
    expect(getDocument(db, userId!, id)).toMatchObject({ contentType: 'topic', title: 'Cloud Computing', userId });
  });
});

describe('createDeck', () => {
  it('stores a deck in the topic, owned by the current user', async () => {
    const topicId = seedTopic('Cloud');
    const { id } = JSON.parse(await invoke('create_deck', { title: 'Azure', topicId }));

    expect(getDocument(db, userId!, id)).toMatchObject({ contentType: 'deck', title: 'Azure', topicId, description: null });
  });
});

describe('a new deck with the name of one the user has', () => {
  it.each([
    ['in no topic', {}],
    ['archived', { isArchived: true }],
  ])('is not put to the user, and the model is given the deck they have (%s)', async (_, fields) => {
    const topicId = seedTopic('Science');
    const id = seedDeck('Tides and the Moon', fields);
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name: 'create_deck', arguments: JSON.stringify({ title: 'tides and the moon ', topicId }) }] }));
    reply('/ai/completion/stream', streamReply({ content: 'You have that deck.' }));
    let review: InterruptPayload | undefined;

    await agent.sendMessage('File it in Tides and the Moon', threadId, { onInterrupt: (payload) => (review = payload) });

    expect(review).toBeUndefined();
    expect(documentsOfUser('deck')).toHaveLength(1);
    expect(ai.sent[1]!.body.messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining(`id="${id}"`) });
  });

  it('is put to the user when they asked for a second', async () => {
    const topicId = seedTopic('Science');
    seedDeck('Biology');

    const review = await proposal(await startThread(), 'create_deck', { title: 'Biology', topicId, second: true });

    expect(actionsOf(review)[0]!.payload).toMatchObject({ title: 'Biology', topicTitle: 'Science' });
  });
});

describe("an approved new deck whose topic isn't one of the user's", () => {
  it.each([
    ['a missing topic', () => 'missing-topic'],
    ["another user's topic", () => {
      const id = seedTopic('Their topic');
      signIn(newUser());
      return id;
    }],
    ['a deck', () => seedDeck('Azure')],
  ])('creates no deck in %s, and tells the model', async (_, destination) => {
    const topicId = destination();
    const threadId = await startThread();
    const review = await proposal(threadId, 'create_deck', { title: 'Compute', topicId });
    reply('/ai/completion/stream', streamReply({ content: 'Which topic?' }));

    await agent.resume(threadId, { approvedActions: actionsOf(review) });

    expect(documentsOfUser('deck').filter((deck) => deck.title === 'Compute')).toEqual([]);
    expect(ai.sent[1]!.body.messages).toContainEqual(
      expect.objectContaining({ role: 'tool', content: expect.stringContaining(`Not a topic: id="${topicId}"`) }),
    );
  });
});

describe('the review of a new deck', () => {
  it('names the topic the deck goes in, and shows its description', async () => {
    const topicId = seedTopic('Cloud');

    const review = await proposal(await startThread(), 'create_deck', { title: 'Azure', topicId, description: 'Azure services' });

    expect(actionsOf(review)[0]!.payload).toMatchObject({ title: 'Azure', topicTitle: 'Cloud', description: 'Azure services' });
  });

  it("says so when the topic isn't one of the user's", async () => {
    const review = await proposal(await startThread(), 'create_deck', { title: 'Azure', topicId: 'missing-topic' });

    expect(actionsOf(review)[0]!.payload).toMatchObject({ topicTitle: 'Topic missing-topic (not found)' });
  });
});

describe('createNote', () => {
  it('stores the note with its fields, owned by the current user', async () => {
    const deckId = seedDeck('Azure');
    const { id } = JSON.parse(
      await invoke('create_note', { title: 'Azure VMs', content: 'Virtual machines in Azure.', deckId, deckTitle: null, tags: ['azure', 'compute'] }),
    );

    expect(getDocument(db, userId!, id)).toMatchObject({
      contentType: 'note',
      userId,
      title: 'Azure VMs',
      content: 'Virtual machines in Azure.',
      topicId: deckId,
      tags: ['azure', 'compute'],
      isArchived: false,
    });
  });

  it('files the note under no deck when given null, and with no tags when they are omitted', async () => {
    const { id } = JSON.parse(await invoke('create_note', { title: 'Bare Note', content: 'Content.', deckId: null, deckTitle: null }));

    expect(getDocument(db, userId!, id)).toMatchObject({ topicId: null, tags: [] });
  });

  it('makes the note due for review one day after it is created', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const { id } = JSON.parse(await invoke('create_note', { title: 'Due', content: 'Content.', deckId: null, deckTitle: null }));

    expect(getDocument(db, userId!, id)?.reviewData.nextReviewDate).toBe('2026-03-02T09:00:00.000Z');
  });

  it('creates nothing when no one is signed in', async () => {
    signIn(null);

    await expect(invoke('create_note', { title: 'Orphan', content: 'Content.', deckId: null, deckTitle: null })).rejects.toThrow('No one is signed in');
  });

  it('refuses arguments its schema does not allow', async () => {
    await expect(invoke('create_note', { title: 'No content' })).rejects.toThrow();
  });
});

describe('create_note through the approval step', () => {
  const propose = (threadId: string) =>
    proposal(threadId, 'create_note', { title: 'Original Title', content: 'Original content.', deckId: null, deckTitle: null, tags: ['original-tag'] });

  it('writes nothing while the review is waiting for the user', async () => {
    const review = await propose(await startThread());

    expect(review.type).toBe('operation-review');
    expect(notesOfUser()).toEqual([]);
  });

  it('writes the edited title, content and tags when the user edits before approving', async () => {
    const threadId = await startThread();
    await propose(threadId);
    reply('/ai/completion/stream', streamReply({ content: 'Created.' }));

    await agent.resume(threadId, {
      approvedActions: [
        { type: 'create_note', label: 'Edited Title', payload: { title: 'Edited Title', content: 'Edited content.', tags: ['edited-tag'] } },
      ],
    });

    const notes = notesOfUser();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: 'Edited Title', content: 'Edited content.', tags: ['edited-tag'] });
  });

  it('writes the proposed note unchanged when the user approves without edits', async () => {
    const threadId = await startThread();
    const review = await propose(threadId);
    reply('/ai/completion/stream', streamReply({ content: 'Created.' }));

    await agent.resume(threadId, { approvedActions: actionsOf(review) });

    const notes = notesOfUser();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: 'Original Title', content: 'Original content.', tags: ['original-tag'] });
  });

  it('writes nothing when the user declines', async () => {
    const threadId = await startThread();
    await propose(threadId);
    reply('/ai/completion/stream', streamReply({ content: 'Okay, not created.' }));

    await agent.resume(threadId, { approvedActions: [] });

    expect(notesOfUser()).toEqual([]);
    expect(ai.sent[1]!.body.messages).toContainEqual(expect.objectContaining({ role: 'tool', content: 'User declined.' }));
  });

  it('resumes from storage alone, as after a reload', async () => {
    const threadId = await startThread();
    const review = await propose(threadId);
    reply('/ai/completion/stream', streamReply({ content: 'Created.' }));

    const reloaded = createStudyAgent(context);
    expect(await reloaded.resume(threadId, { approvedActions: actionsOf(review) })).toBe('Created.');

    expect(notesOfUser()).toHaveLength(1);
    expect((await reloaded.threadHistory(threadId)).map((m) => m.role)).toEqual(['user', 'operation-result', 'assistant']);
  });
});

describe('updateNote', () => {
  it('changes the title and content of the named note only', async () => {
    const id = seedNote({ title: 'Old', content: 'Old content.' });
    const otherId = seedNote({ title: 'Other', content: 'Other content.' });

    await invoke('update_note', { id, title: 'New Title', content: 'New content.' });

    expect(stored(id)).toMatchObject({ title: 'New Title', content: 'New content.' });
    expect(stored(otherId)).toMatchObject({ title: 'Other', content: 'Other content.' });
  });

  it('adds and removes tags on the named note only', async () => {
    const id = seedNote({ tags: ['azure', 'cloud'] });
    const otherId = seedNote({ tags: ['azure', 'cloud'] });

    await invoke('update_note', { id, addTags: ['devops'], removeTags: ['cloud'] });

    expect(stored(id)?.tags).toEqual(['azure', 'devops']);
    expect(stored(otherId)?.tags).toEqual(['azure', 'cloud']);
  });

  it('keeps one copy of a tag the note already has', async () => {
    const id = seedNote({ tags: ['azure'] });

    await invoke('update_note', { id, addTags: ['azure', 'cloud'] });

    expect(stored(id)?.tags).toEqual(['azure', 'cloud']);
  });

  it('rejects an id that matches no note', async () => {
    await expect(invoke('update_note', { id: 'missing-id', title: 'X' })).rejects.toThrow('Note not found: id="missing-id"');
  });

  it("leaves another user's note unchanged and reports it not found", async () => {
    const id = seedNoteOfAnotherUser();

    await expect(invoke('update_note', { id, title: 'Hijacked', content: 'Hijacked.' })).rejects.toThrow(`Note not found: id="${id}"`);

    expectUntouched(id);
  });

  it('finds no note when no user is signed in', async () => {
    const id = seedNote({ title: 'Theirs', content: 'Their content.' });
    signIn(null);

    await expect(invoke('update_note', { id, title: 'Hijacked' })).rejects.toThrow(`Note not found: id="${id}"`);

    expectUntouched(id);
  });
});

describe('archiveNote', () => {
  it('archives the note so searches no longer return it', async () => {
    const id = seedNote({ title: 'Archive me' });
    const keptId = seedNote({ title: 'Keep me' });

    await invoke('archive_note', { id, title: 'Archive me' });

    expect(stored(id)?.isArchived).toBe(true);
    const found = JSON.parse(await invoke('search_notes', {}));
    expect(found.map((n: { id: string }) => n.id)).toEqual([keptId]);
  });

  it('says so when the id matches no note', async () => {
    expect(await invoke('archive_note', { id: 'missing-id' })).toBe('Note not found: id="missing-id"');
  });

  it("leaves another user's note unchanged and reports it not found", async () => {
    const id = seedNoteOfAnotherUser();

    expect(await invoke('archive_note', { id })).toBe(`Note not found: id="${id}"`);

    expectUntouched(id);
  });

  it('finds no note when no user is signed in', async () => {
    const id = seedNote({ title: 'Theirs', content: 'Their content.' });
    signIn(null);

    expect(await invoke('archive_note', { id })).toBe(`Note not found: id="${id}"`);

    expectUntouched(id);
  });
});

describe('deleteNote', () => {
  it('deletes the note so it can no longer be read or found', async () => {
    const id = seedNote({ title: 'Delete me' });
    const keptId = seedNote({ title: 'Keep me' });

    await invoke('delete_note', { id, title: 'Delete me' });

    expect(getDocument(db, userId!, id)).toBeUndefined();
    expect(stored(id)?._deleted).toBe(true);
    const found = JSON.parse(await invoke('search_notes', {}));
    expect(found.map((n: { id: string }) => n.id)).toEqual([keptId]);
  });

  it('says so when the id matches no note', async () => {
    expect(await invoke('delete_note', { id: 'missing-id' })).toBe('Note not found: id="missing-id"');
  });

  it("leaves another user's note unchanged and reports it not found", async () => {
    const id = seedNoteOfAnotherUser();

    expect(await invoke('delete_note', { id })).toBe(`Note not found: id="${id}"`);

    expectUntouched(id);
  });

  it('finds no note when no user is signed in', async () => {
    const id = seedNote({ title: 'Theirs', content: 'Their content.' });
    signIn(null);

    expect(await invoke('delete_note', { id })).toBe(`Note not found: id="${id}"`);

    expectUntouched(id);
  });
});

describe('moveNote', () => {
  it("moves the user's notes to the deck", async () => {
    const deckId = seedDeck('Azure');
    const id = seedNote();

    const result = await invoke('move_note', { noteIds: [id], deckId });

    expect(JSON.parse(result)).toMatchObject({ moved: 1 });
    expect(stored(id)?.topicId).toBe(deckId);
  });

  it("skips another user's note and leaves it in its deck", async () => {
    const theirDeckId = seedDeck('Their deck');
    const theirId = seedNote({ title: 'Theirs', content: 'Their content.', topicId: theirDeckId });
    signIn(newUser());
    const deckId = seedDeck('Mine');

    const result = await invoke('move_note', { noteIds: [theirId], deckId });

    expect(JSON.parse(result)).toMatchObject({ moved: 0 });
    expect(stored(theirId)?.topicId).toBe(theirDeckId);
  });

  it("rejects another user's deck as not a deck", async () => {
    const theirDeckId = seedDeckOfAnotherUser();
    const id = seedNote();

    await expect(invoke('move_note', { noteIds: [id], deckId: theirDeckId })).rejects.toThrow(`Not a deck: id="${theirDeckId}"`);

    expect(stored(id)?.topicId).toBeNull();
  });
});

describe('bulkUpdateNotes', () => {
  it("tags and archives the user's notes", async () => {
    const id = seedNote({ tags: ['azure'] });

    const result = await invoke('bulk_update_notes', { noteIds: [id], addTags: ['cloud'], isArchived: true });

    expect(JSON.parse(result)).toMatchObject({ updated: 1 });
    expect(stored(id)).toMatchObject({ tags: ['azure', 'cloud'], isArchived: true });
  });

  it('skips a note already in the state asked for', async () => {
    const id = seedNote({ tags: ['azure'], isArchived: true });

    const result = await invoke('bulk_update_notes', { noteIds: [id], addTags: ['azure'], isArchived: true });

    expect(JSON.parse(result)).toMatchObject({ updated: 0 });
  });

  it("skips another user's note and leaves it unchanged", async () => {
    const id = seedNoteOfAnotherUser();

    const result = await invoke('bulk_update_notes', { noteIds: [id], addTags: ['hijacked'], isArchived: true });

    expect(JSON.parse(result)).toMatchObject({ updated: 0 });
    expectUntouched(id);
    expect(stored(id)?.tags).toEqual([]);
  });
});

describe("a review day's id given to a note tool", () => {
  let id: string;
  let before: unknown;

  beforeEach(() => {
    id = `reviewDay-${userId}-2026-11-17`;
    seed({ id, contentType: 'reviewDay', date: '2026-11-17' });
    before = stored(id);
  });

  afterEach(() => {
    expect(stored(id)).toEqual(before);
  });

  it('update_note reports no note', async () => {
    await expect(invoke('update_note', { id, title: 'Renamed' })).rejects.toThrow(`Note not found: id="${id}"`);
  });

  it('archive_note reports no note', async () => {
    expect(await invoke('archive_note', { id })).toBe(`Note not found: id="${id}"`);
  });

  it('delete_note reports no note', async () => {
    expect(await invoke('delete_note', { id })).toBe(`Note not found: id="${id}"`);
  });

  it('move_note skips it', async () => {
    const deckId = seedDeck('Mine');

    expect(JSON.parse(await invoke('move_note', { noteIds: [id], deckId }))).toMatchObject({ moved: 0 });
  });

  it('bulk_update_notes skips it', async () => {
    const result = await invoke('bulk_update_notes', { noteIds: [id], addTags: ['cloud'], isArchived: true });

    expect(JSON.parse(result)).toMatchObject({ updated: 0 });
  });
});

describe('the approval card', () => {
  it('shows the note being updated, and what it changes from', async () => {
    const id = seedNote({ title: 'Old title', content: 'Old content.' });

    const review = await proposal(await startThread(), 'update_note', { id, title: 'New title' });

    expect(actionsOf(review)).toEqual([
      { type: 'update_note', label: 'Old title', payload: { id, noteTitle: 'Old title', title: 'New title' }, before: { title: 'Old title' } },
    ]);
  });

  it('names the notes moved and both decks', async () => {
    const from = seedDeck('Old deck');
    const to = seedDeck('New deck');
    const id = seedNote({ title: 'VMs', topicId: from });

    const review = await proposal(await startThread(), 'move_note', { noteIds: [id, 'missing'], deckId: to });

    expect(review.value).toMatchObject({
      description: 'Move 1 note to deck "New deck"',
      actions: [{ label: 'VMs', payload: { notes: 'VMs', deckTitle: 'New deck' }, before: { deckTitle: 'Old deck' } }],
    });
  });

  it('lists every note moved, with the deck each one leaves', async () => {
    const from = seedDeck('Old deck');
    const to = seedDeck('New deck');
    const noteIds = ['A', 'B', 'C', 'D', 'E', 'F'].map((title) => seedNote({ title, topicId: from }));

    const review = await proposal(await startThread(), 'move_note', { noteIds: [...noteIds, seedNote({ title: 'Loose' }), 'missing'], deckId: to });

    expect(actionsOf(review)[0]!.payload!.list).toEqual([
      ...['A', 'B', 'C', 'D', 'E', 'F'].map((title) => ({ title, deckTitle: 'Old deck' })),
      { title: 'Loose' },
      { title: 'Note missing (not found)' },
    ]);
  });

  it('marks a note already in the deck it moves to, and not one in another deck of the same name', async () => {
    const from = seedDeck('Week 1');
    const to = seedDeck('Week 1');
    const noteIds = [seedNote({ title: 'Moves', topicId: from }), seedNote({ title: 'Stays', topicId: to })];

    const review = await proposal(await startThread(), 'move_note', { noteIds, deckId: to });

    expect(actionsOf(review)[0]!.payload!.list).toEqual([
      { title: 'Moves', deckTitle: 'Week 1' },
      { title: 'Stays', deckTitle: 'Week 1', stays: true },
    ]);
  });

  it('lists every note a bulk change makes', async () => {
    const titles = ['A', 'B', 'C', 'D', 'E', 'F'];
    const noteIds = titles.map((title) => seedNote({ title }));

    const review = await proposal(await startThread(), 'bulk_update_notes', { noteIds, addTags: ['cloud'] });

    expect(actionsOf(review)[0]!.payload!.list).toEqual(titles.map((title) => ({ title })));
  });

  it('shows the text of a note it would delete', async () => {
    const id = seedNote({ title: 'VMs', content: 'Virtual machines.' });

    const review = await proposal(await startThread(), 'delete_note', { id });

    expect(actionsOf(review)[0]).toMatchObject({ payload: { id }, before: { content: 'Virtual machines.' } });
  });
});

describe("the approval card for another user's note", () => {
  it('shows none of its title or content for update_note', async () => {
    const id = seedNoteOfAnotherUser();

    const review = await proposal(await startThread(), 'update_note', { id, title: 'New', content: 'New content.' });

    expect(review.type).toBe('operation-review');
    expect(JSON.stringify(review.value)).not.toContain('Theirs');
    expect(JSON.stringify(review.value)).not.toContain('Their content.');
  });

  it.each(['move_note', 'bulk_update_notes'])('shows none of its title or deck names for %s', async (name) => {
    const theirDeckId = seedDeck('Their old deck');
    const id = seedNote({ title: 'Theirs', content: 'Their content.', topicId: theirDeckId });
    const otherDeckId = seedDeck('Their deck');
    signIn(newUser());

    const args = name === 'move_note' ? { noteIds: [id], deckId: otherDeckId } : { noteIds: [id], addTags: ['x'] };
    const review = JSON.stringify((await proposal(await startThread(), name, args)).value);

    expect(review).not.toContain('Theirs');
    expect(review).not.toContain('Their old deck');
    expect(review).not.toContain('Their deck');
  });
});

describe('update_note through the approval step', () => {
  async function approveEdited(args: Record<string, unknown>, edits: Record<string, unknown>) {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_0', name: 'get_notes_by_id', arguments: JSON.stringify({ noteId: args.id }) }] }));
    const [action] = actionsOf(await proposal(threadId, 'update_note', args));
    reply('/ai/completion/stream', streamReply({ content: 'Updated.' }));
    await agent.resume(threadId, { approvedActions: [{ ...action!, payload: { ...action!.payload, ...edits } }] });
  }

  it('writes the title and text the user edited before approving', async () => {
    const id = seedNote({ title: 'VMs', content: 'Old text.' });

    await approveEdited({ id, content: 'Proposed text.' }, { title: 'Virtual machines', content: 'Edited text.' });

    expect(stored(id)).toMatchObject({ title: 'Virtual machines', content: 'Edited text.' });
  });

  it('writes to the note reviewed, whatever id the approval carries', async () => {
    const id = seedNote({ title: 'VMs', content: 'Old text.' });
    const other = seedNote({ title: 'Disks', content: 'Storage.' });

    await approveEdited({ id, content: 'Proposed text.' }, { id: other });

    expect(stored(id)).toMatchObject({ content: 'Proposed text.' });
    expect(stored(other)).toMatchObject({ content: 'Storage.' });
  });
});

describe('archive_note through the approval step', () => {
  it("leaves another user's note unarchived when the user approves the model's call", async () => {
    const id = seedNoteOfAnotherUser();
    const threadId = await startThread();
    const review = await proposal(threadId, 'archive_note', { id, title: 'Theirs' });
    reply('/ai/completion/stream', streamReply({ content: 'Archived.' }));

    await agent.resume(threadId, { approvedActions: actionsOf(review) });

    expectUntouched(id);
    expect(ai.sent[1]!.body.messages).toContainEqual(expect.objectContaining({ role: 'tool', content: expect.stringContaining(`Note not found: id="${id}"`) }));
  });
});

describe('a model turn that mixes changes with a question', () => {
  it('applies an approved change once, however many times the turn stops to ask', async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({
      toolCalls: [
        { id: 'call_1', name: 'create_note', arguments: '{"title":"VMs","content":"Compute.","deckId":null,"deckTitle":null}' },
        { id: 'call_2', name: 'ask_user', arguments: '{"question":"Which deck?"}' },
        { id: 'call_3', name: 'ask_user', arguments: '{"question":"Any tags?"}' },
      ],
    }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Save this', threadId, { onInterrupt: (payload) => (review = payload) });

    await agent.resume(threadId, { approvedActions: actionsOf(review!) });
    await agent.resume(threadId, ['Azure']);
    reply('/ai/completion/stream', streamReply({ content: 'Saved.' }));
    await agent.resume(threadId, ['none']);

    expect(notesOfUser().map((note) => note.title)).toEqual(['VMs']);
  });
});

describe('the review of a destructive change', () => {
  it.each(['delete_note', 'archive_note'])('names the note %s changes by its id, not the title the model gave', async (name) => {
    const id = seedNote({ title: 'Actual note' });

    const review = await proposal(await startThread(), name, { id, title: 'Some other note' });

    expect(JSON.stringify(review.value)).toContain('Actual note');
    expect(JSON.stringify(review.value)).not.toContain('Some other note');
  });
});

describe('the review of a new note', () => {
  it("names the deck the note goes in by its own title, not the words the user used for it", async () => {
    const deckId = seedDeck('Actual deck');

    const review = await proposal(await startThread(), 'create_note', { title: 'VMs', content: 'Compute.', deckId, deckTitle: 'actual' });

    expect(actionsOf(review)[0]!.payload).toMatchObject({ deckId, deckTitle: 'Actual deck' });
  });

  it("says so when the deck isn't one of the user's", async () => {
    const theirs = seedDeckOfAnotherUser();

    const review = await proposal(await startThread(), 'create_note', { title: 'VMs', content: 'Compute.', deckId: theirs, deckTitle: 'Their deck' });

    expect(actionsOf(review)[0]!.payload).toMatchObject({ deckTitle: `Deck ${theirs} (not found)` });
  });
});

describe("an approved new note whose deck isn't one of the user's", () => {
  it.each([
    ['a missing deck', () => 'missing-deck'],
    ["another user's deck", () => seedDeckOfAnotherUser()],
    ['a topic', () => seed({ contentType: 'topic', title: 'Cloud' })],
  ])('creates no note in %s, and tells the model', async (_, destination) => {
    const deckId = destination();
    const threadId = await startThread();
    const review = await proposal(threadId, 'create_note', { title: 'VMs', content: 'Compute.', deckId, deckTitle: null });
    reply('/ai/completion/stream', streamReply({ content: 'Which deck?' }));

    await agent.resume(threadId, { approvedActions: actionsOf(review) });

    expect(notesOfUser()).toEqual([]);
    expect(ai.sent[1]!.body.messages).toContainEqual(
      expect.objectContaining({ role: 'tool', content: expect.stringContaining(`Not a deck: id="${deckId}"`) }),
    );
  });
});

describe('a write call with arguments its schema refuses', () => {
  it.each([
    ['move_note', { deckId: 'd1' }],
    ['bulk_update_notes', { noteIds: ['n1'], addTags: 'not-a-list' }],
    ['bulk_update_notes', { noteIds: Array.from({ length: 501 }, (_, i) => `n${i}`), isArchived: true }],
  ])('asks for no review, changes nothing, and tells the model (%s)', async (name, args) => {
    const id = seedNote({ id: 'n1', tags: [] });
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name, arguments: JSON.stringify(args) }] }));
    reply('/ai/completion/stream', streamReply({ content: 'Let me fix that.' }));
    let review: InterruptPayload | undefined;

    const answer = await agent.sendMessage('Do it', threadId, { onInterrupt: (payload) => (review = payload) });

    expect(review).toBeUndefined();
    expect(answer).toBe('Let me fix that.');
    expect(stored(id)).toMatchObject({ tags: [], isArchived: false });
    expect(ai.sent[1]!.body.messages).toContainEqual(expect.objectContaining({ role: 'tool', content: expect.stringContaining('Tool error') }));
  });
});

describe('a sync after the agent runs', () => {
  it('pushes the notes, decks and topics it wrote, and none of its checkpoints', async () => {
    const server = contentServer(userId!);
    // An account the server already holds, so its first sync saves no AI mode.
    server.save({ id: 'older-note', title: 'Older' });
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({
      toolCalls: [
        { id: 'call_1', name: 'create_topic', arguments: '{"title":"Cloud"}' },
        { id: 'call_2', name: 'create_note', arguments: '{"title":"VMs","content":"Compute.","deckId":null,"deckTitle":null}' },
      ],
    }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Make a topic and a note', threadId, { onInterrupt: (payload) => (review = payload) });
    await agent.resume(threadId, { approvedActions: actionsOf(review!) }, { onInterrupt: (payload) => (review = payload) });
    // The topic exists only once the model's first turn is approved, so its id is read when the model is next asked.
    reply('/ai/completion/stream', {
      calls: ['create_deck'],
      response: () => {
        const topicId = documentsOfUser('topic')[0]!.id;
        return streamReply({ toolCalls: [{ id: 'call_3', name: 'create_deck', arguments: JSON.stringify({ title: 'Azure', topicId }) }] })
          .response as Response;
      },
    });
    await agent.resume(threadId, { approvedActions: actionsOf(review!) });
    reply('/ai/completion/stream', streamReply({ content: 'Done.' }));
    await agent.resume(threadId, { approvedActions: actionsOf(review!) });
    expect(db.select().from(schema.agentCheckpointWrites).all().length).toBeGreaterThan(0);

    await syncContent(db, userId!, serverRequest(() => server));

    const pushed = server.pushes.flat().map((row) => row.newDocumentState!);
    expect(pushed.map((doc) => doc.contentType).sort()).toEqual(['deck', 'note', 'thread', 'topic']);
    expect(pushed.find((doc) => doc.contentType === 'note')).toMatchObject({ title: 'VMs', userId });
    expect(JSON.stringify(server.pushes)).not.toContain('checkpointNs');
    expect(JSON.stringify(server.pushes)).not.toContain('taskId');
  });

  it('pushes a change a tool made to a note already synced', async () => {
    const server = contentServer(userId!);
    const id = seedNote({ title: 'VMs' });
    await syncContent(db, userId!, serverRequest(() => server));

    await invoke('update_note', { id, addTags: ['azure'] });
    await invoke('archive_note', { id });
    await syncContent(db, userId!, serverRequest(() => server));

    expect(server.get(id)).toMatchObject({ tags: ['azure'], isArchived: true });
  });
});

