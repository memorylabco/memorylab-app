// @vitest-environment node
import { emptyCheckpoint } from '@langchain/langgraph-checkpoint';
import { createDocument, getDocument, saveAgentCheckpointWrites, saveConnection, storePull, syncContent } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import { contentServer, serverRequest } from '@memorylab/storage/test/contentServer';
import { describe, expect, it, vi } from 'vitest';

import { createStudyAgent } from './agent';
import { threadTitle } from './ai';
import { StorageCheckpointSaver } from './checkpointSaver';
import extensionThread from './test/extensionThread.json';
import secondQuestionThread from './test/secondQuestionThread.json';
import { completionReply, generatingReply, streamReply } from './test/fakeAiEndpoint';
import {
  agent,
  ai,
  context,
  db,
  invoke,
  newUser,
  related as fakeRelated,
  reply,
  seed,
  seedDeck,
  seedNote,
  seedNoteOfAnotherUser,
  signIn,
  startThread,
  storage,
  useAgentHarness,
  userId,
} from './test/harness';
import type { InterruptPayload, MessageAttachment, OperationPlan } from './types';

useAgentHarness();

describe('getTopics', () => {
  it("lists the current user's topics and no one else's", async () => {
    const id = seed({ contentType: 'topic', title: 'Azure' });
    createDocument(db, { id: 't2', userId: 'someone-else', contentType: 'topic', title: 'Theirs' });

    const result = await invoke('get_topics', {});

    expect(JSON.parse(result)).toEqual([{ id, title: 'Azure', description: null }]);
  });

  it('says so when the user has no topics', async () => {
    expect(await invoke('get_topics', {})).toBe('No topics found.');
  });
});

describe('getDecks', () => {
  it("lists every deck of the user's, archived ones and those in no topic too, with the topic each is in", async () => {
    const topic = seed({ contentType: 'topic', title: 'Cloud' });
    const inTopic = seedDeck('Azure', { topicId: topic });
    const archived = seedDeck('Old', { isArchived: true });
    const loose = seedDeck('Biology');
    const orphan = seedDeck('Orphan', { topicId: 'deleted-topic' });
    createDocument(db, { id: 'd3', userId: 'someone-else', contentType: 'deck', title: 'Theirs', topicId: topic });

    const decks = JSON.parse(await invoke('get_decks', {})) as { id: string }[];

    const of = (id: string) => decks.find((deck) => deck.id === id);
    expect(decks).toHaveLength(4);
    expect(of(inTopic)).toEqual({ id: inTopic, title: 'Azure', description: null, topicId: topic, topic: 'Cloud' });
    expect(of(loose)).toEqual({ id: loose, title: 'Biology', description: null, topicId: null, topic: null });
    expect(of(archived)).toMatchObject({ topic: null, archived: true });
    expect(of(orphan)).toMatchObject({ topicId: null, topic: null });
  });

  it("can't be asked for one topic's decks, as that would leave out those in no topic", async () => {
    await expect(invoke('get_decks', { topicId: 'any' })).rejects.toThrow('topicId');
  });
});

describe('getPages', () => {
  it("lists the user's unarchived pages, with their text when asked", async () => {
    const id = seed({
      contentType: 'page',
      title: 'Cells',
      content: {
        type: 'doc',
        content: [
          { type: 'heading', content: [{ type: 'text', text: 'Cells' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Mitochondria make ATP.' }] },
        ],
      },
    });
    seed({ contentType: 'page', title: 'Archived', isArchived: true });

    const pages = JSON.parse(await invoke('get_pages', { includeContent: true }));

    expect(pages).toEqual([{ id, title: 'Cells', topicId: null, content: 'Cells\nMitochondria make ATP.' }]);
  });
});

describe('getTags', () => {
  it("lists each tag once across the user's unarchived notes", async () => {
    seedNote({ tags: ['azure', 'cloud'] });
    seedNote({ tags: ['azure', 'devops'] });
    seedNote({ tags: ['archived-only'], isArchived: true });
    createDocument(db, { id: 'theirs', userId: 'someone-else', contentType: 'note', title: 'x', tags: ['theirs'] });

    const tags = JSON.parse(await invoke('get_tags', {}));

    expect(tags.sort()).toEqual(['azure', 'cloud', 'devops']);
  });

  it('says so when the user has no tags', async () => {
    expect(await invoke('get_tags', {})).toBe('No tags found.');
  });
});

describe('searchNotes', () => {
  it("finds the current user's matching notes and none of another user's", async () => {
    createDocument(db, { id: 'theirs', userId: newUser(), contentType: 'note', title: 'Kubernetes pods' });
    seedNote({ title: 'Kubernetes services' });

    const found = JSON.parse(await invoke('search_notes', { query: 'kubernetes' }));

    expect(found.map((n: { title: string }) => n.title)).toEqual(['Kubernetes services']);
  });

  it('ranks title matches above content matches, and filters by tags', async () => {
    seedNote({ title: 'Networking', content: 'Azure VNets', tags: ['azure'] });
    seedNote({ title: 'Azure VMs', content: 'Compute', tags: ['azure'] });
    seedNote({ title: 'Azure Functions', content: 'Serverless', tags: ['azure', 'serverless'] });

    const found = JSON.parse(await invoke('search_notes', { query: 'azure', excludeTags: ['serverless'], includeContent: false }));

    expect(found.map((n: { title: string }) => n.title)).toEqual(['Azure VMs', 'Networking']);
    expect(found[0]).not.toHaveProperty('content');
  });

  it('finds notes holding every word of the query, in any order, those with the exact text first', async () => {
    seedNote({ title: 'Recall', content: 'Memory that is still working' });
    seedNote({ title: 'Memory, working and long-term' });
    seedNote({ title: 'Baddeley', content: 'A model of working memory' });
    seedNote({ title: 'Working hours' });

    const found = JSON.parse(await invoke('search_notes', { query: 'working memory' }));

    expect(found.map((n: { title: string }) => n.title)).toEqual(['Baddeley', 'Memory, working and long-term', 'Recall']);
  });

  it.each(['why spacing works', 'Which of my notes explain why spacing works?'])(
    "finds the notes on a question's subject when none holds every word, and says so (%s)",
    async (query) => {
      seedNote({ title: 'Spaced repetition', content: 'Reviewing just before you forget.' });
      seedNote({ title: 'The spacing effect', content: 'Study spread over days lasts.' });
      seedNote({ title: 'Why Rome fell', content: 'How the Republic works.' });

      const { note, results } = JSON.parse(await invoke('search_notes', { query }));

      expect(note).toMatch(/no note holds every word/i);
      expect(results.map((n: { title: string }) => n.title).sort()).toEqual(['Spaced repetition', 'The spacing effect']);
      expect(results[0].holds).toEqual(['spacing']);
    },
  );

  it('finds notes with another form of a word after those with the word itself', async () => {
    seedNote({ title: 'Spaced repetition' });
    seedNote({ title: 'The spacing effect' });
    seedNote({ title: 'Repetition' });

    const found = JSON.parse(await invoke('search_notes', { query: 'spacing' }));

    expect(found.map((n: { title: string }) => n.title)).toEqual(['The spacing effect', 'Spaced repetition']);
  });

  it.each(['spacing', 'why spacing works'])('takes no word that only starts the same as a form of the one searched for (%s)', async (query) => {
    for (const title of ['Spacecraft', 'Spacetime', 'Spacious homes', 'Spacewalk', 'SpaceX', 'The spacing effect', 'Spaced repetition']) seedNote({ title });

    const found = JSON.parse(await invoke('search_notes', { query }));

    expect((found.results ?? found).map((n: { title: string }) => n.title).sort()).toEqual(['Spaced repetition', 'The spacing effect']);
  });

  it('adds only notes with a form of every word to those that hold every word', async () => {
    seedNote({ title: 'Computer memory' });
    seedNote({ title: 'Working memory' });
    seedNote({ title: 'Memories at work' });

    const found = JSON.parse(await invoke('search_notes', { query: 'working memory' }));

    expect(found.map((n: { title: string }) => n.title)).toEqual(['Working memory', 'Memories at work']);
  });

  it('puts first the notes that hold most of the words, and the rarest', async () => {
    for (const n of [1, 2, 3]) seedNote({ title: `Memory ${n}`, content: 'On memory.' });
    seedNote({ title: 'Sleep', content: 'Consolidation of a memory.' });
    seedNote({ title: 'Glue', content: 'Consolidation of wood.' });

    const { results } = JSON.parse(await invoke('search_notes', { query: 'memory consolidation hippocampus', limit: 2 }));

    expect(results.map((n: { title: string }) => n.title)).toEqual(['Sleep', 'Glue']);
  });

  it('matches some of the words only from the start of a word, and in a tag too', async () => {
    seedNote({ title: 'Aerospace' });
    seedNote({ title: 'Untitled', content: '', tags: ['spacing'] });

    const { results } = JSON.parse(await invoke('search_notes', { query: 'spacing schedules' }));

    expect(results.map((n: { title: string }) => n.title)).toEqual(['Untitled']);
  });

  it('finds words written without spaces between them', async () => {
    seedNote({ title: '記憶の仕組み', content: '海馬は記憶を固定する。' });

    const { results } = JSON.parse(await invoke('search_notes', { query: '海馬 睡眠' }));

    expect(results).toHaveLength(1);
  });

  it('names the words no note holds, when none holds any', async () => {
    seedNote({ title: 'Why Rome fell' });

    const answer = await invoke('search_notes', { query: 'why photosynthesis works' });

    expect(answer).toMatch(/^No matching notes found/);
    expect(answer).toContain('photosynthesis');
    expect(answer).not.toMatch(/"why"|"works"/);
  });

  it('searches archived notes instead when asked', async () => {
    seedNote({ title: 'Kept' });
    const archived = seedNote({ title: 'Archived', isArchived: true });

    const found = JSON.parse(await invoke('search_notes', { archived: true }));

    expect(found.map((n: { id: string }) => n.id)).toEqual([archived]);
  });
});

describe('getNotesByDeck and getNotesByTopic', () => {
  it("list a deck's unarchived notes, and every deck's in a topic", async () => {
    const topic = seed({ contentType: 'topic', title: 'Cloud' });
    const azure = seedDeck('Azure', { topicId: topic });
    const aws = seedDeck('AWS', { topicId: topic });
    const vm = seedNote({ title: 'VMs', content: 'See [[n9|Disks]]', topicId: azure });
    const ec2 = seedNote({ title: 'EC2', topicId: aws });
    seedNote({ title: 'Archived', topicId: azure, isArchived: true });

    const inDeck = JSON.parse(await invoke('get_notes_by_deck', { deckId: azure, includeContent: true }));
    const inTopic = JSON.parse(await invoke('get_notes_by_topic', { topicId: topic }));

    expect(inDeck).toEqual([{ id: vm, title: 'VMs', deckId: azure, content: 'See Disks' }]);
    expect(inTopic.map((n: { id: string }) => n.id).sort()).toEqual([vm, ec2].sort());
  });
});

describe('getNoteById', () => {
  it("reads the user's note in full, and not another user's", async () => {
    const id = seedNote({ title: 'Mine', content: 'Full content.' });
    createDocument(db, { id: 'theirs', userId: newUser(), contentType: 'note', title: 'Theirs' });

    expect(JSON.parse(await invoke('get_notes_by_id', { noteId: id }))).toEqual({
      id,
      title: 'Mine',
      deckId: null,
      content: 'Full content.',
    });
    expect(await invoke('get_notes_by_id', { noteId: 'theirs' })).toBe('Note not found: id="theirs"');
  });
});

describe('ask_user', () => {
  it("asks the user, and gives the model their answer", async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: '{"question":"Which deck?"}' }] }));
    let asked: InterruptPayload | undefined;
    await agent.sendMessage('File my note', threadId, { onInterrupt: (payload) => (asked = payload) });
    reply('/ai/completion/stream', streamReply({ content: 'Filed in Azure.' }));

    const answer = await agent.resume(threadId, ['Azure']);

    expect(asked).toEqual({ type: 'clarification', value: [{ question: 'Which deck?', choices: [] }], call: 'call_1', id: expect.any(String) });
    expect(answer).toBe('Filed in Azure.');
    expect(ai.sent[1]!.body.messages).toContainEqual({ role: 'user', content: '[Clarification: "Which deck?" → "Azure"]' });
  });
});

describe('two questions asked in one turn', () => {
  const askUser = (id: string, question: string) => ({ id, name: 'ask_user', arguments: JSON.stringify({ question }) });

  it('are asked one at a time, the model being told to ask the other next', async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [askUser('call_1', 'Which deck?'), askUser('call_2', 'Which tag?')] }));
    await agent.sendMessage('File my note', threadId);
    reply('/ai/completion/stream', streamReply({ toolCalls: [askUser('call_3', 'Which tag?')] }));

    await agent.resume(threadId, ['Azure'], { question: await agent.pendingQuestion(threadId) });

    expect(await agent.pendingQuestion(threadId)).toMatchObject({ value: [{ question: 'Which tag?' }], call: 'call_3' });
    expect(ai.sent[1]!.body.messages.slice(-3)).toEqual([
      { role: 'tool', toolCallId: 'call_1', content: 'Azure' },
      { role: 'tool', toolCallId: 'call_2', content: expect.stringMatching(/^Not asked/) },
      { role: 'user', content: '[Clarification: "Which deck?" → "Azure"]' },
    ]);
  });

  it('are both answered in a thread an earlier release left waiting on the second', async () => {
    const { thread, writes } = secondQuestionThread;
    storePull(db, userId!, [{ ...thread, userId: userId!, serverEtag: '"1"' } as never], { token: 'save-1' });
    saveAgentCheckpointWrites(db, userId!, writes);
    const question = await agent.pendingQuestion(thread.id);
    expect(question).toMatchObject({ value: [{ question: 'Which tag?' }] });
    reply('/ai/completion/stream', streamReply({ content: 'Filed.' }));

    expect(await agent.resume(thread.id, ['cells'], { question })).toBe('Filed.');

    expect(ai.sent[0]!.body.messages.slice(-2).map((message) => message.content)).toEqual([
      '[Clarification: "Which deck?" → "Azure"]',
      '[Clarification: "Which tag?" → "cells"]',
    ]);
  });

  it('keep the first answer in the thread when the other is passed over', async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [askUser('call_1', 'Which deck?'), askUser('call_2', 'Which tag?')] }));
    await agent.sendMessage('File my note', threadId);
    reply('/ai/completion/stream', streamReply({ toolCalls: [askUser('call_3', 'Which tag?')] }));
    await agent.resume(threadId, ['Azure'], { question: await agent.pendingQuestion(threadId) });
    reply('/ai/completion/stream', streamReply({ content: 'All right.' }));

    await agent.sendMessage('Never mind', threadId);

    expect(await agent.threadHistory(threadId)).toContainEqual({ role: 'clarification-result', content: '', question: 'Which deck?', answer: 'Azure' });
  });
});

describe('a question waiting for an answer', () => {
  it('is still waiting when the thread opens in a page loaded afresh, and the answer carries the run on', async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: '{"question":"Which deck?"}' }] }));
    let asked: InterruptPayload | undefined;
    await agent.sendMessage('File my note', threadId, { onInterrupt: (payload) => (asked = payload) });

    const reloaded = createStudyAgent(context);

    expect(await reloaded.pendingQuestion(threadId)).toEqual(asked);
    reply('/ai/completion/stream', streamReply({ content: 'Filed in Azure.' }));
    expect(await reloaded.resume(threadId, ['Azure'])).toBe('Filed in Azure.');
    expect(await reloaded.pendingQuestion(threadId)).toBeUndefined();
  });

  it('stays waiting when given the answer to an earlier question worded the same', async () => {
    const threadId = await startThread();
    const askUser = (id: string) => ({ id, name: 'ask_user', arguments: JSON.stringify({ question: 'Which deck?' }) });
    reply('/ai/completion/stream', streamReply({ toolCalls: [askUser('call_1')] }));
    reply('/ai/completion/stream', streamReply({ toolCalls: [askUser('call_2')] }));
    let first: InterruptPayload | undefined;
    await agent.sendMessage('File my note', threadId, { onInterrupt: (payload) => (first = payload) });
    let second: InterruptPayload | undefined;
    await agent.resume(threadId, ['Azure'], { question: first, onInterrupt: (payload) => (second = payload) });
    reply('/ai/completion/stream', streamReply({ content: 'Filed.' }));

    let asked: InterruptPayload | undefined;
    await agent.resume(threadId, ['Azure'], { question: first, onInterrupt: (payload) => (asked = payload) });

    expect(second).toMatchObject({ type: 'clarification', value: [{ question: 'Which deck?' }] });
    expect(asked).toEqual(second);
    expect(await agent.pendingQuestion(threadId)).toEqual(second);
  });

  it("isn't there on a thread that asked nothing, or one that doesn't exist", async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ content: 'Hello.' }));
    await agent.sendMessage('Hi', threadId);

    expect(await agent.pendingQuestion(threadId)).toBeUndefined();
    expect(await agent.pendingQuestion('no-such-thread')).toBeUndefined();
  });
});

describe('an agent made without its write tools', () => {
  it('offers the model only the tools that change nothing', async () => {
    const reader = createStudyAgent(context, { writes: false });
    reply('/ai/completion/stream', streamReply({ content: 'Hello.' }));

    await reader.sendMessage('Hi', await startThread());

    const offered = ai.sent[0]!.body.tools!.map((tool) => tool.name);
    expect(offered).toEqual(expect.arrayContaining(['search_notes', 'get_notes_by_id', 'ask_user']));
    const writes = ['create_note', 'update_note', 'move_note', 'bulk_update_notes', 'archive_note', 'delete_note', 'create_topic', 'create_deck'];
    expect(offered.filter((name) => writes.includes(name))).toEqual([]);
  });
});

describe('tools the agent runs', () => {
  it('tell the screen when each has finished, and whether it worked', async () => {
    seedNote({ title: 'VMs' });
    reply(
      '/ai/completion/stream',
      streamReply({
        toolCalls: [
          { id: 'call_1', name: 'search_notes', arguments: '{"query":"VMs"}' },
          { id: 'call_2', name: 'search_notes', arguments: '{"limit":"many"}' },
        ],
      }),
    );
    reply('/ai/completion/stream', streamReply({ content: 'Found it.' }));
    const events: string[] = [];

    await agent.sendMessage('Find VMs', await startThread(), {
      onStatus: (status) => events.push(status),
      onToolEnd: (name, ok) => events.push(`${name} ${ok ? 'worked' : 'failed'}`),
    });

    expect(events).toEqual([
      'Thinking...',
      'Searching notes...',
      'search_notes worked',
      'Searching notes...',
      'search_notes failed',
      'Thinking...',
    ]);
  });
});

describe('the notes an answer read', () => {
  const calls = (...called: [string, Record<string, unknown>][]) =>
    streamReply({ toolCalls: called.map(([name, args], i) => ({ id: `call_${i + 1}`, name, arguments: JSON.stringify(args) })) });

  it('are each note whose text its tools gave the model, once, and not those it only listed', async () => {
    const deck = seedDeck('Cell Biology');
    const etc = seedNote({ title: 'Electron transport chain', content: 'Pumps protons.', topicId: deck });
    const rotor = seedNote({ title: 'ATP synthase as a rotor', content: 'Protons turn it.', topicId: deck });
    seedNote({ title: 'Krebs cycle', content: 'In the matrix.', topicId: deck });
    const threadId = await startThread();
    reply('/ai/completion/stream', calls(['search_notes', { query: 'pumps' }], ['get_notes_by_deck', { deckId: deck }]));
    reply('/ai/completion/stream', calls(['get_notes_by_id', { noteId: rotor }], ['get_notes_by_id', { noteId: etc }]));
    reply('/ai/completion/stream', streamReply({ content: 'More membrane holds more chains.' }));

    await agent.sendMessage('Why do cristae matter?', threadId);

    expect((await agent.threadHistory(threadId)).at(-1)).toEqual({
      role: 'assistant',
      content: 'More membrane holds more chains.',
      read: [
        { id: etc, title: 'Electron transport chain' },
        { id: rotor, title: 'ATP synthase as a rotor' },
      ],
    });
  });

  it('are none for a follow-up to an answer that only listed notes, which says it has what was seen earlier', async () => {
    const deck = seedDeck('Cell Biology');
    seedNote({ title: 'Krebs cycle', content: 'In the matrix.', topicId: deck });
    const threadId = await startThread();
    reply('/ai/completion/stream', calls(['get_notes_by_deck', { deckId: deck }]));
    reply('/ai/completion/stream', streamReply({ content: 'Krebs cycle.' }));
    await agent.sendMessage('List my notes', threadId);
    reply('/ai/completion/stream', streamReply({ content: 'Krebs cycle was first.' }));

    await agent.sendMessage('What was the first title?', threadId);

    expect((await agent.threadHistory(threadId)).at(-1)).toEqual({ role: 'assistant', content: 'Krebs cycle was first.', seenEarlier: true });
  });

  it('include the notes and pages whose text was sent with the question, and not one sent by name alone', async () => {
    const etc = seedNote({ title: 'Electron transport chain', content: 'Pumps protons.' });
    const threadId = await startThread();
    reply('/ai/completion/stream', calls(['get_notes_by_id', { noteId: etc }]));
    reply('/ai/completion/stream', streamReply({ content: 'It pumps protons.' }));

    await agent.sendMessage('What does this do?', threadId, {
      attachments: [
        { type: 'mention', id: 'mito', title: 'Mitochondria', contentType: 'note', content: 'Cristae fold.' },
        { type: 'mention', id: etc, title: 'Electron transport chain', contentType: 'note', content: 'Pumps protons.' },
        { type: 'mention', id: 'week3', title: 'Week 3', contentType: 'page', content: 'ATP synthase spins.' },
        { type: 'mention', id: 'empty', title: 'Empty', contentType: 'note' },
        { type: 'mention', id: 'bio', title: 'Cell Biology', contentType: 'deck' },
      ],
    });

    expect((await agent.threadHistory(threadId)).at(-1)).toMatchObject({
      read: [
        { id: 'mito', title: 'Mitochondria' },
        { id: etc, title: 'Electron transport chain' },
        { id: 'week3', title: 'Week 3', page: true },
      ],
    });
  });

  it('include a page whose text its tools gave the model', async () => {
    const page = seed({ contentType: 'page', title: 'Week 3', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ATP synthase spins.' }] }] } });
    const threadId = await startThread();
    reply('/ai/completion/stream', calls(['get_pages', { includeContent: true }]));
    reply('/ai/completion/stream', streamReply({ content: 'It spins.' }));

    await agent.sendMessage('Summarise my pages', threadId);

    expect((await agent.threadHistory(threadId)).at(-1)).toMatchObject({ read: [{ id: page, title: 'Week 3', page: true }] });
  });

  it.each([
    ['listed notes by title', 'get_notes_by_deck', { deckId: 'bio' }],
    ['searched and found none', 'search_notes', { query: 'world cup' }],
  ])('are none when its tools only %s, and the answer says they looked', async (_, name, args) => {
    seed({ id: 'bio', contentType: 'deck', title: 'Cell Biology' });
    seedNote({ title: 'Krebs cycle', content: 'In the matrix.', topicId: 'bio' });
    const threadId = await startThread();
    reply('/ai/completion/stream', calls([name, args]));
    reply('/ai/completion/stream', streamReply({ content: 'An answer.' }));

    await agent.sendMessage('A question', threadId);

    expect((await agent.threadHistory(threadId)).at(-1)).toEqual({ role: 'assistant', content: 'An answer.', looked: true });
  });

  it('include those a search found by only some of its words', async () => {
    const id = seedNote({ title: 'The spacing effect', content: 'Study spread over days lasts.' });
    const threadId = await startThread();
    reply('/ai/completion/stream', calls(['search_notes', { query: 'why spacing works' }]));
    reply('/ai/completion/stream', streamReply({ content: 'It lasts.' }));

    await agent.sendMessage('Why does spacing work?', threadId);

    expect((await agent.threadHistory(threadId)).at(-1)).toMatchObject({ read: [{ id, title: 'The spacing effect' }] });
  });

  it('are only those read for that answer, not for an earlier one', async () => {
    const etc = seedNote({ title: 'Electron transport chain', content: 'Pumps protons.' });
    const threadId = await startThread();
    reply('/ai/completion/stream', calls(['get_notes_by_id', { noteId: etc }]));
    reply('/ai/completion/stream', streamReply({ content: 'It pumps protons.' }));
    await agent.sendMessage('What does the chain do?', threadId);
    reply('/ai/completion/stream', streamReply({ content: 'Hello.' }));

    await agent.sendMessage('Hi', threadId);

    const answers = (await agent.threadHistory(threadId)).filter((message) => message.role === 'assistant');
    expect(answers).toEqual([
      { role: 'assistant', content: 'It pumps protons.', read: [{ id: etc, title: 'Electron transport chain' }] },
      { role: 'assistant', content: 'Hello.', seenEarlier: true },
    ]);
  });
});

describe('a question left without an answer', () => {
  const STREAM = '/ai/completion/stream';
  const failing = { response: new Response('Server error', { status: 500 }), calls: [] };
  const fail = () => reply(STREAM, { ...failing, response: failing.response.clone() });
  const callTool = (name: string, args: Record<string, unknown>) =>
    streamReply({ toolCalls: [{ id: 'call_1', name, arguments: JSON.stringify(args) }] });
  const users = async (threadId: string) => (await agent.threadHistory(threadId)).filter((message) => message.role === 'user');

  it('is asked again in its thread, with what was sent with it, without repeating it', async () => {
    const threadId = await startThread();
    fail();
    const attachments = [{ type: 'mention' as const, id: 'n1', title: 'VMs', contentType: 'note' as const, content: 'Compute.' }];
    await expect(agent.sendMessage('What is this?', threadId, { attachments })).rejects.toThrow();
    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: true });
    reply(STREAM, streamReply({ content: 'A virtual machine.' }));

    expect(await agent.retry(threadId)).toBe('A virtual machine.');

    expect(ai.sent[1]!.body.messages).toEqual(ai.sent[0]!.body.messages);
    expect(await users(threadId)).toHaveLength(1);
    expect(await agent.unanswered(threadId)).toBeUndefined();
  });

  it('goes on from the tools that had run', async () => {
    seedNote({ title: 'VMs', content: 'Compute.' });
    const threadId = await startThread();
    reply(STREAM, callTool('search_notes', { query: 'vms' }));
    fail();
    await expect(agent.sendMessage('What are VMs?', threadId)).rejects.toThrow();
    reply(STREAM, streamReply({ content: 'Compute.' }));

    await agent.retry(threadId);

    expect(ai.sent).toHaveLength(3);
    expect(ai.sent[2]!.body.messages.filter((message) => message.role === 'tool')).toHaveLength(1);
  });

  it('is asked again only while the thread is still at it, not at a later question', async () => {
    const threadId = await startThread();
    fail();
    await expect(agent.sendMessage('First?', threadId)).rejects.toThrow();
    const first = (await agent.unanswered(threadId))!;
    reply(STREAM, streamReply({ content: 'One.' }));
    await agent.retry(threadId, { at: first.at });
    fail();
    await expect(agent.sendMessage('Second?', threadId)).rejects.toThrow();
    const sent = ai.sent.length;

    expect(await agent.retry(threadId, { at: first.at })).toBe('');

    expect(ai.sent).toHaveLength(sent);
    reply(STREAM, streamReply({ content: 'Two.' }));
    expect(await agent.retry(threadId, { at: (await agent.unanswered(threadId))!.at })).toBe('Two.');
  });

  // The content API sends nothing of an answer that calls a tool and is cut off at its length limit.
  it('tells the model its answer was too long when nothing of it came, and goes on with what it does then', async () => {
    const id = seedNote({ title: 'Tides', content: 'The tide is ebbing.' });
    const threadId = await startThread();
    reply(STREAM, streamReply({ content: '' }));
    reply(STREAM, callTool('update_note', { id, replace: [{ old: 'ebbing', new: 'falling' }] }));
    let review: InterruptPayload | undefined;

    await agent.sendMessage('Change ebbing to falling', threadId, { onInterrupt: (payload) => (review = payload) });

    expect(review).toMatchObject({ value: { actions: [{ payload: { content: 'The tide is falling.' } }] } });
    expect(ai.sent[1]!.body.messages.slice(0, -1)).toEqual(ai.sent[0]!.body.messages);
    expect(ai.sent[1]!.body.messages.at(-1)).toEqual({ role: 'user', content: expect.stringMatching(/too long.*replace.*tell the user/s) });
  });

  it.each([
    ['only drafts notes', { drafting: true }],
    ['is offered no change of notes', { writes: false }],
  ])('tells the model only to answer in fewer words where it %s', async (_, options) => {
    const reader = createStudyAgent(context, options);
    const threadId = await startThread();
    reply(STREAM, streamReply({ content: '' }));
    reply(STREAM, streamReply({ content: 'Shorter.' }));

    expect(await reader.sendMessage('Tell me all about tides', threadId)).toBe('Shorter.');

    const { messages, tools } = ai.sent[1]!.body;
    expect(tools!.map((tool) => tool.name)).not.toContain('update_note');
    expect(messages.at(-1)!.content).toMatch(/fewer words/);
    expect(messages.at(-1)!.content).not.toMatch(/update_note/);
  });

  it('tells the model to change only some words where it drafts notes and changes others, as on the phone', async () => {
    const phone = createStudyAgent(context, { drafting: true, writes: ['update_note'] });
    for (const content of ['', 'It is too long.']) reply(STREAM, streamReply({ content }));

    await phone.sendMessage('Translate my note', await startThread());

    expect(ai.sent[1]!.body.messages.at(-1)!.content).toMatch(/update_note with replace/);
  });

  const long = 'The tide turns twice a day. '.repeat(500);

  it.each<[string, (id: string) => { attachments?: MessageAttachment[] }, boolean]>([
    ['sent with the message', (id) => ({ attachments: [{ type: 'mention', id, title: 'Tides', contentType: 'note', content: long }] }), false],
    ['read with a tool', () => ({}), true],
  ])('is told beside a long note, %s, that it is too long to write out again', async (_, options, reads) => {
    const id = seedNote({ title: 'Tides', content: long });
    if (reads) reply(STREAM, callTool('get_notes_by_id', { noteId: id }));
    reply(STREAM, streamReply({ content: 'It is too long.' }));

    await agent.sendMessage('Translate my note', await startThread(), options(id));

    expect(ai.sent.at(-1)!.body.messages.at(-1)!.content).toMatch(/too long for you to write out again.*one part/s);
  });

  it('is told nothing of the kind beside a note it can write out', async () => {
    const id = seedNote({ title: 'Tides', content: 'Short.' });
    reply(STREAM, callTool('get_notes_by_id', { noteId: id }));
    reply(STREAM, streamReply({ content: 'Yes.' }));

    await agent.sendMessage('Translate my note', await startThread(), { attachments: [{ type: 'mention', id, title: 'Tides', contentType: 'note', content: 'Short.' }] });

    expect(JSON.stringify(ai.sent.at(-1)!.body.messages)).not.toMatch(/too long/);
  });

  it('says so to the user when an answer stops in the middle of a sentence at the length limit', async () => {
    const threadId = await startThread();
    reply(STREAM, streamReply({ content: `${long}In the morning the` }));
    let shown = '';

    const answer = await agent.sendMessage('Put it in the present tense', threadId, { onToken: (token) => (shown += token) });

    expect(answer).toMatch(/In the morning the…\n\n.*too long to finish.*one part/s);
    expect(shown).toBe(answer);
    expect((await agent.threadHistory(threadId)).at(-1)).toMatchObject({ role: 'assistant', content: answer });
  });

  it.each([
    ['a long answer that ends where it should', `${long}That is all.`],
    ['a long answer that ends in a list', `${long}\n\n- spring tides\n- neap tides`],
    ['a long answer that ends in code', `${long}\n\n\`\`\`\nlet tide = 1\n\`\`\``],
    ['a short answer with no full stop', 'Twice a day'],
  ])('says nothing of the kind of %s', async (_, content) => {
    reply(STREAM, streamReply({ content }));

    expect(await agent.sendMessage('Tell me about tides', await startThread())).toBe(content);
  });

  it('keeps nothing in the thread of the answer that was too long, or of what the model was told', async () => {
    const threadId = await startThread();
    reply(STREAM, streamReply({ content: '' }));
    reply(STREAM, streamReply({ content: 'That note is too long for me to rewrite in one go.' }));

    expect(await agent.sendMessage('Translate my note', threadId)).toBe('That note is too long for me to rewrite in one go.');

    expect(await agent.unanswered(threadId)).toBeUndefined();
    expect((await agent.threadHistory(threadId)).map((message) => message.role)).toEqual(['user', 'assistant']);
    reply(STREAM, streamReply({ content: 'Yes.' }));
    await agent.sendMessage('A part, then?', threadId);
    expect(ai.sent.at(-1)!.body.messages).toHaveLength(3);
  });

  it('is one whose reply came back empty, on the first try and when asked again', async () => {
    const threadId = await startThread();
    for (const content of ['', '']) reply(STREAM, streamReply({ content }));
    await expect(agent.sendMessage('What are VMs?', threadId)).rejects.toThrow('Agent failed to generate a response');
    expect((await agent.threadHistory(threadId)).map((message) => message.role)).toEqual(['user']);
    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: true });
    for (const content of [' \n', '']) reply(STREAM, streamReply({ content }));
    await expect(agent.retry(threadId)).rejects.toThrow('Agent failed to generate a response');
    expect(await agent.unanswered(threadId)).toMatchObject({ canRetry: true });
    reply(STREAM, streamReply({ content: 'Compute.' }));

    expect(await agent.retry(threadId)).toBe('Compute.');

    expect(await users(threadId)).toHaveLength(1);
  });

  it('is not one that was answered, or that waits for the user, and neither is asked again', async () => {
    const threadId = await startThread();
    reply(STREAM, streamReply({ content: 'Hello.' }));
    await agent.sendMessage('Hi', threadId);
    expect(await agent.unanswered(threadId)).toBeUndefined();
    await agent.retry(threadId);
    reply(STREAM, callTool('ask_user', { question: 'Which deck?' }));
    await agent.sendMessage('File it', threadId);

    expect(await agent.unanswered(threadId)).toBeUndefined();
    await agent.retry(threadId);

    expect(ai.sent).toHaveLength(2);
    expect(await agent.pendingQuestion(threadId)).toMatchObject({ type: 'clarification' });
  });
});

describe('streamed replies', () => {
  it('reads a text reply whose event is cut mid-line across chunks', async () => {
    reply('/ai/completion/stream', streamReply({ content: 'Azure VMs are virtual machines.' }, { chunkSize: 8 }));

    expect(await agent.sendMessage('What are Azure VMs?', await startThread())).toBe('Azure VMs are virtual machines.');
  });

  it('reads a tool call whose event is cut mid-line across chunks', async () => {
    const args = { question: 'Which deck should it go in?' };
    reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: JSON.stringify(args) }] }, { chunkSize: 8 }));
    let asked: InterruptPayload | undefined;

    await agent.sendMessage('File my note', await startThread(), { onInterrupt: (p) => (asked = p) });

    expect(asked).toMatchObject({ type: 'clarification', value: [{ question: 'Which deck should it go in?', choices: [] }] });
  });

  it('streams each token to the screen as it arrives', async () => {
    reply('/ai/completion/stream', streamReply({ content: 'Hello there.' }, { chunkSize: 4 }));
    const tokens: string[] = [];

    await agent.sendMessage('Hi', await startThread(), { onToken: (token) => tokens.push(token) });

    expect(tokens.join('')).toBe('Hello there.');
  });

  it('sends the mentioned notes with the message', async () => {
    reply('/ai/completion/stream', streamReply({ content: 'Done.' }));

    await agent.sendMessage('Summarise this', await startThread(), {
      attachments: [{ type: 'mention', id: 'n1', title: 'VMs', contentType: 'note', content: 'Compute.' }],
    });

    expect(ai.sent[0]!.body.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Summarise this\n\n<context name="[VMs] (note, id: n1)">\nCompute.\n</context>',
    });
  });
});

describe('a reply cut short', () => {
  it('fails the message, and keeps no truncated answer in the thread, when the stream ends without its closing event', async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ content: 'Azure VMs are' }, { unfinished: true }));

    await expect(agent.sendMessage('What are Azure VMs?', threadId)).rejects.toThrow();

    expect(await agent.threadHistory(threadId)).not.toContainEqual(expect.objectContaining({ role: 'assistant' }));
  });

  it('cancels the request a stopped run is waiting on, and streams nothing after', async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', generatingReply('Azure '));
    const tokens: string[] = [];
    let stopped = false;

    const answer = agent.sendMessage('What are Azure VMs?', threadId, {
      onToken: (token) => {
        tokens.push(token);
        if (!stopped) {
          stopped = true;
          agent.abort();
        }
      },
    });

    await answer;
    expect(ai.sent[0]!.signal?.aborted).toBe(true);
    expect(tokens).toEqual(['Azure ']);
  });
});

describe('a run stopped mid-chunk', () => {
  it('streams no token after the one it was stopped on, though the rest came in the same chunk', async () => {
    reply('/ai/completion/stream', streamReply({ content: ['Azure ', 'VMs ', 'are'] }, { chunkSize: 10_000 }));
    const tokens: string[] = [];

    const answer = await agent.sendMessage('What are Azure VMs?', await startThread(), {
      onToken: (token) => {
        tokens.push(token);
        agent.abort();
      },
    });

    expect(tokens).toEqual(['Azure ']);
    expect(answer).toBe('Azure ');
  });
});

describe('a run stopped before its first token', () => {
  const stopOnThinking = (status: string) => {
    if (status === 'Thinking...') agent.abort();
  };

  it("returns nothing, and doesn't replay the thread's earlier answer", async () => {
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ content: 'An earlier answer.' }));
    await agent.sendMessage('First question', threadId);
    reply('/ai/completion/stream', generatingReply());
    const tokens: string[] = [];

    const answer = await agent.sendMessage('Second question', threadId, { onStatus: stopOnThinking, onToken: (t) => tokens.push(t) });

    expect(answer).toBe('');
    expect(tokens).toEqual([]);
  });

  it('returns nothing on a new thread, rather than failing', async () => {
    reply('/ai/completion/stream', generatingReply());

    expect(await agent.sendMessage('A question', await startThread(), { onStatus: stopOnThinking })).toBe('');
  });
});

describe('find_related_notes', () => {
  const related = (anchorIds: string[], relationTypes?: string[]) =>
    invoke('find_related_notes', { anchorIds, ...(relationTypes ? { relationTypes } : {}) });
  const connect = (fields: Parameters<typeof saveConnection>[2]) => saveConnection(db, userId!, fields);

  it('says so without asking the server when no anchor is the user’s note', async () => {
    seedNote({ title: 'Other' });
    const theirs = seedNoteOfAnotherUser();

    expect(await related(['missing-id', theirs])).toBe('No related notes found.');
    expect(fakeRelated.sent).toEqual([]);
    expect(ai.sent).toEqual([]);
  });

  it('returns the notes connected to the anchor, each explained by its connection, without asking the model', async () => {
    const krebs = seedNote({ title: 'Krebs cycle', content: 'Acetyl-CoA joins oxaloacetate.' });
    const respiration = seedNote({ title: 'Cellular respiration' });
    const glycolysis = seedNote({ title: 'Glycolysis' });
    const reason = 'The Krebs cycle is the second stage of cellular respiration.';
    connect({ fromNoteId: krebs, toNoteId: respiration, relation: 'partOf', reason, madeBy: 'ai', confidence: 0.9 });
    connect({ fromNoteId: glycolysis, toNoteId: krebs, relation: 'prerequisite' });

    const { matches } = JSON.parse(await related([krebs]));

    expect(matches).toEqual([
      {
        id: respiration,
        title: 'Cellular respiration',
        source: 'connection',
        relationType: 'partOf',
        explanation: `Krebs cycle is part of Cellular respiration. ${reason}`,
      },
      { id: glycolysis, title: 'Glycolysis', source: 'connection', relationType: 'prerequisite', explanation: 'Glycolysis is a prerequisite for Krebs cycle.' },
    ]);
    expect(ai.sent).toEqual([]);
  });

  it('returns a link a person made with no type or reason as a connection, saying only that the notes are connected', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    const linked = seedNote({ title: 'Verano' });
    connect({ fromNoteId: anchor, toNoteId: linked });

    const { matches } = JSON.parse(await related([anchor]));

    expect(matches).toEqual([{ id: linked, title: 'Verano', source: 'connection', explanation: 'Caliente is connected to Verano.' }]);
  });

  it('leaves out a connection no one has applied, and one to an archived note', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    const archived = seedNote({ title: 'Archived', isArchived: true });
    connect({ fromNoteId: anchor, toNoteId: seedNote({ title: 'Removed' }), relation: 'sameIdea', state: 'removed' });
    connect({ fromNoteId: anchor, toNoteId: seedNote({ title: 'Proposed' }), relation: 'sameIdea', state: 'toCheck', madeBy: 'ai' });
    connect({ fromNoteId: anchor, toNoteId: archived, relation: 'sameIdea' });

    expect(await related([anchor])).toBe('No related notes found.');
  });

  it('adds the notes nearest in meaning that no connection lists, saying no connection explains them', async () => {
    const anchor = seedNote({ title: 'Caliente', content: 'Hot, as in [[n9|Temperature]].' });
    const frio = seedNote({ title: 'Frío' });
    const templado = seedNote({ title: 'Templado' });
    const archived = seedNote({ title: 'Archived', isArchived: true });
    connect({ fromNoteId: anchor, toNoteId: frio, relation: 'contrastsWith' });
    fakeRelated.nearest = () => [frio, archived, 'not-on-this-device', templado];

    const { matches } = JSON.parse(await related([anchor]));

    expect(matches.map((match: { id: string }) => match.id)).toEqual([frio, templado]);
    expect(matches[1]).toEqual({
      id: templado,
      title: 'Templado',
      source: 'meaning',
      explanation: 'Close in meaning to Caliente, but no connection between them says how.',
    });
    expect(fakeRelated.sent).toEqual([{ title: 'Caliente', content: 'Hot, as in Temperature.', exclude: [anchor, frio] }]);
  });

  it('finds the connections of every anchor, among them, and the notes close in meaning to all of them together', async () => {
    const a = seedNote({ title: 'Mitochondria', content: 'The powerhouse of the cell.' });
    const b = seedNote({ title: 'ATP', content: 'The cell’s energy currency.' });
    const c = seedNote({ title: 'Chloroplast' });
    connect({ fromNoteId: a, toNoteId: b, relation: 'causes', reason: 'Mitochondria make ATP.' });
    connect({ fromNoteId: c, toNoteId: b, relation: 'causes' });
    fakeRelated.nearest = () => [c];

    const { matches } = JSON.parse(await related([a, b]));

    expect(matches).toEqual([
      { id: b, title: 'ATP', source: 'connection', relationType: 'causes', explanation: 'Mitochondria causes ATP. Mitochondria make ATP.' },
      { id: c, title: 'Chloroplast', source: 'connection', relationType: 'causes', explanation: 'Chloroplast causes ATP.' },
    ]);
    expect(fakeRelated.sent).toEqual([
      { title: 'Mitochondria\nATP', content: 'The powerhouse of the cell.\n\nThe cell’s energy currency.', exclude: [a, b, c] },
    ]);
  });

  it('keeps only the types asked for, and says how many others it left out', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    const frio = seedNote({ title: 'Frío' });
    connect({ fromNoteId: anchor, toNoteId: seedNote({ title: 'Ardiente' }), relation: 'sameIdea' });
    connect({ fromNoteId: anchor, toNoteId: frio, relation: 'contrastsWith' });
    fakeRelated.nearest = () => [seedNote({ title: 'Templado' })];

    const { matches, filteredOut } = JSON.parse(await related([anchor], ['contrastsWith']));

    expect(matches).toEqual([expect.objectContaining({ id: frio, relationType: 'contrastsWith' })]);
    expect(filteredOut).toBe(2);
  });

  it('takes the word kinds the agent preset names, a synonym or translation being the same idea and an antonym a contrast', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    const ardiente = seedNote({ title: 'Ardiente' });
    const frio = seedNote({ title: 'Frío' });
    connect({ fromNoteId: anchor, toNoteId: ardiente, relation: 'sameIdea' });
    connect({ fromNoteId: anchor, toNoteId: frio, relation: 'contrastsWith' });
    connect({ fromNoteId: anchor, toNoteId: seedNote({ title: 'Temperatura' }), relation: 'partOf' });

    const ids = async (types: string[]) => JSON.parse(await related([anchor], types)).matches.map((match: { id: string }) => match.id);

    expect(await ids(['synonym'])).toEqual([ardiente]);
    expect(await ids(['translation'])).toEqual([ardiente]);
    expect(await ids(['antonym'])).toEqual([frio]);
    expect(await related([anchor], ['cognate'])).toContain('3 candidate(s) found but excluded by the type filter');
  });

  it('says a word kind was matched by a broader connection type, which is not evidence of that word relation', async () => {
    const anchor = seedNote({ title: 'Mitosis' });
    connect({ fromNoteId: anchor, toNoteId: seedNote({ title: 'Meiosis' }), relation: 'contrastsWith' });

    const { notice } = JSON.parse(await related([anchor], ['antonym']));

    expect(notice).toContain('antonym was matched as contrastsWith');
    expect(notice).toMatch(/broader/);
  });

  it('mentions the filter when results were found but all filtered out', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    connect({ fromNoteId: anchor, toNoteId: seedNote({ title: 'Frío' }), relation: 'contrastsWith' });

    const result = await related([anchor], ['sameIdea']);

    expect(result).toContain('excluded by the type filter');
    expect(result).toContain('1 candidate');
  });

  it('still returns the connections while the server has finding by meaning off, and says only they were searched', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    const frio = seedNote({ title: 'Frío' });
    connect({ fromNoteId: anchor, toNoteId: frio, relation: 'contrastsWith' });
    fakeRelated.status = 404;

    const result = JSON.parse(await related([anchor]));

    expect(result.matches).toEqual([expect.objectContaining({ id: frio })]);
    expect(result.notice).toMatch(/off/);
  });

  it('says only connections were searched when it finds none while finding by meaning is off', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    fakeRelated.status = 404;

    const result = await related([anchor]);

    expect(result).toMatch(/^No related notes found\./);
    expect(result).toMatch(/only .*connections/);
  });

  it('still returns the connections when finding by meaning fails', async () => {
    const anchor = seedNote({ title: 'Caliente' });
    const frio = seedNote({ title: 'Frío' });
    connect({ fromNoteId: anchor, toNoteId: frio, relation: 'contrastsWith' });
    fakeRelated.status = 500;

    const result = JSON.parse(await related([anchor]));

    expect(result.matches).toEqual([expect.objectContaining({ id: frio })]);
    expect(result.notice).toMatch(/failed/);
  });
});

describe('a quiz', () => {
  const question = (text: string, correctAnswer = 'A') => JSON.stringify({ question: text, choices: ['A', 'B'], correctAnswer });

  async function startQuiz(threadId: string, total: number) {
    reply('/ai/completion/stream', streamReply({
      toolCalls: [{ id: 'call_1', name: 'start_quiz', arguments: JSON.stringify({ topic: 'Azure', notes: [{ title: 'VMs', content: 'Compute.' }], total }) }],
    }));
    let asked: InterruptPayload | undefined;
    await agent.sendMessage('Quiz me', threadId, { onInterrupt: (payload) => (asked = payload) });
    return asked;
  }

  it('asks each question the model generates, and records the answers in the thread', async () => {
    const threadId = await startThread();
    reply('/ai/completion', completionReply(question('What is Azure?')));
    const first = await startQuiz(threadId, 2);
    reply('/ai/completion/stream', streamReply({ content: 'Great job!' }));
    reply('/ai/completion', completionReply(question('What is a VM?', 'B')));
    let second: InterruptPayload | undefined;

    await agent.resume(threadId, '  a ', { onInterrupt: (payload) => (second = payload) });

    expect(first).toMatchObject({ type: 'quiz-question', value: { question: { question: 'What is Azure?' }, index: 0, total: 2 } });
    expect(second).toMatchObject({ type: 'quiz-question', value: { question: { question: 'What is a VM?' }, index: 1 } });
    // A correct answer, whatever its case and spaces, makes the next question harder.
    expect(ai.sent.at(-1)!.body.messages[0]!.content).toContain('Target difficulty: hard');
    expect(ai.sent.at(-1)!.body.messages[0]!.content).toContain('Q1: What is Azure? — correct');
    expect(await agent.threadHistory(threadId)).toContainEqual(
      expect.objectContaining({ role: 'quiz-result', userAnswer: '  a ', correctAnswer: 'A', index: 0 }),
    );
  });

  it('asks again rather than repeat a question already asked', async () => {
    const threadId = await startThread();
    reply('/ai/completion', completionReply(question('What is Azure?')));
    await startQuiz(threadId, 2);
    reply('/ai/completion/stream', streamReply({ content: 'Not quite.' }));
    reply('/ai/completion', completionReply(question('What is azure')));
    reply('/ai/completion', completionReply(question('What is a VM?')));
    let second: InterruptPayload | undefined;

    await agent.resume(threadId, 'B', { onInterrupt: (payload) => (second = payload) });

    expect(second).toMatchObject({ value: { question: { question: 'What is a VM?' } } });
    expect(ai.sent.at(-1)!.body.messages[0]!.content).toContain('Target difficulty: easy');
  });

  it('asks at most twice as many questions as it has notes', async () => {
    reply('/ai/completion', completionReply(question('What is Azure?')));

    expect(await startQuiz(await startThread(), 10)).toMatchObject({ value: { total: 2 } });
  });
});

describe('threads', () => {
  it('are thread documents, which the next sync pushes with the conversation', async () => {
    const server = contentServer(userId!);
    const threadId = await agent.createThread('Azure chat');
    reply('/ai/completion/stream', streamReply({ content: 'Azure VMs are virtual machines.' }));
    await agent.sendMessage('What are Azure VMs?', threadId);

    await syncContent(db, userId!, serverRequest(() => server));

    const pushed = server.get(threadId)!;
    expect(pushed).toMatchObject({ contentType: 'thread', name: 'Azure chat', topicId: '', userId });
    expect(Object.keys(pushed).sort()).toEqual(
      [...Object.keys(extensionThread), '_deleted', 'serverEtag'].sort(),
    );
  });

  it('open a thread the extension wrote, and carry it on', async () => {
    signIn(extensionThread.userId);
    storePull(db, extensionThread.userId, [{ ...extensionThread, _deleted: false, serverEtag: '"1"' }], { token: 'save-1' });

    expect(await agent.threadHistory(extensionThread.id)).toEqual([
      { role: 'user', content: 'What are Azure VMs?' },
      { role: 'assistant', content: 'Azure VMs are virtual machines.' },
      { role: 'user', content: 'Save that as a note' },
      expect.objectContaining({ role: 'operation-result', approved: true }),
      { role: 'assistant', content: 'Saved.' },
    ]);

    reply('/ai/completion/stream', streamReply({ content: 'They run in Azure.' }));
    expect(await agent.sendMessage('Where do they run?', extensionThread.id)).toBe('They run in Azure.');
    expect(ai.sent[0]!.body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'tool', 'assistant', 'user']);
  });

  it('save their checkpoint in the encoding the extension reads', async () => {
    const threadId = await agent.createThread('Chat');
    reply('/ai/completion/stream', streamReply({ content: 'Hello.' }));
    await agent.sendMessage('Hi', threadId);

    const decode = (field: string) => {
      const { type, data } = JSON.parse(field) as { type: string; data: number[] };
      return { type, value: JSON.parse(new TextDecoder().decode(Uint8Array.from(data))) };
    };
    const ours = decode(getDocument(db, userId!, threadId)!.checkpoint);
    const theirs = decode(extensionThread.checkpoint);

    expect(ours.type).toBe(theirs.type);
    expect(ours.value.v).toBe(theirs.value.v);
    // The extension's LangGraph reads the channels it knows by name, and leaves out this one.
    const { pendingReview: _pendingReview, ...known } = ours.value.channel_values;
    expect(Object.keys(known).sort()).toEqual(Object.keys(theirs.value.channel_values).sort());
    // The extension's LangGraph reads a task channel only as its seen ids and its values.
    expect(ours.value.channel_values.__pregel_tasks).toEqual(theirs.value.channel_values.__pregel_tasks);
    expect(ours.value.channel_values.messages[0]).toMatchObject({
      lc: 1,
      type: 'constructor',
      id: theirs.value.channel_values.messages[0].id,
    });
  });

  it("aren't opened for another user", async () => {
    const threadId = await agent.createThread('Mine');
    reply('/ai/completion/stream', streamReply({ content: 'Hello.' }));
    await agent.sendMessage('Hi', threadId);
    signIn(newUser());

    expect(await agent.threadHistory(threadId)).toEqual([]);
  });
});

describe('a sync after the agent runs', () => {
  it('pushes the thread, and none of the checkpoints or pending writes kept between its steps', async () => {
    const server = contentServer(userId!);
    // An account the server already holds, so its first sync saves no AI mode.
    server.save({ id: 'older-note', title: 'Older' });
    const threadId = await startThread();
    reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: '{"question":"Which deck?"}' }] }));
    await agent.sendMessage('File my note', threadId);
    expect(db.select().from(schema.agentCheckpointWrites).all().length).toBeGreaterThan(0);

    await syncContent(db, userId!, serverRequest(() => server));

    const pushed = server.pushes.flat().map((row) => row.newDocumentState!);
    expect(pushed.map((doc) => doc.id)).toEqual([threadId]);
    expect(JSON.stringify(server.pushes)).not.toContain('taskId');
  });
});

describe('the checkpoint saver', () => {
  const metadata = { source: 'loop' as const, step: 1, parents: {} };

  it("keeps a subgraph's checkpoint and its pending writes in this browser, apart from the thread", async () => {
    const server = contentServer(userId!);
    // An account the server already holds, so its first sync saves no AI mode.
    server.save({ id: 'older-note', title: 'Older' });
    const threadId = await startThread();
    await syncContent(db, userId!, serverRequest(() => server));
    const saver = new StorageCheckpointSaver(context);
    const config = { configurable: { thread_id: threadId, checkpoint_ns: 'quiz:1' } };

    const saved = await saver.put(config, { ...emptyCheckpoint(), id: 'cp-1' }, metadata, {});
    await saver.putWrites(saved, [['messages', ['hello']]], 'task-1');
    const tuple = await saver.getTuple(config);
    await syncContent(db, userId!, serverRequest(() => server));

    expect(tuple?.config.configurable).toMatchObject({ checkpoint_ns: 'quiz:1', checkpoint_id: 'cp-1' });
    expect(tuple?.pendingWrites).toEqual([['task-1', 'messages', ['hello']]]);
    expect(getDocument(db, userId!, threadId)?.checkpoint).toBeUndefined();
    expect(server.pushes.flat()).toHaveLength(1);
    expect(await new StorageCheckpointSaver({ ...context, userId: () => newUser() }).getTuple(config)).toBeUndefined();
  });

  it("forgets a deleted thread's subgraph checkpoints and pending writes", async () => {
    const threadId = await startThread();
    const saver = new StorageCheckpointSaver(context);
    const config = { configurable: { thread_id: threadId, checkpoint_ns: 'quiz:1' } };
    const saved = await saver.put(config, { ...emptyCheckpoint(), id: 'cp-1' }, metadata, {});
    await saver.putWrites(saved, [['messages', ['hello']]], 'task-1');

    await saver.deleteThread(threadId);

    expect(await saver.getTuple(config)).toBeUndefined();
    expect(db.select().from(schema.agentCheckpointWrites).all()).toEqual([]);
  });
});

describe('the AI client', () => {
  it.each([
    ['part of a tag at the end', 'Add a note on osmosis to Biology', 'Biology Note: Osmosis</messenger', 'Biology Note: Osmosis'],
    ['a closing tag', 'Add a note on osmosis', 'Osmosis</title>', 'Osmosis'],
    ['the start of a closing tag', 'Add a note on osmosis', 'Osmosis</', 'Osmosis'],
    ['a pair of tags', 'Add a note on osmosis', '<title>Osmosis</title>', 'Osmosis'],
    ['a pair of tags with words around it', 'Add a note on osmosis', 'Note: <b class="x">Osmosis</b> basics', 'Note: Osmosis basics'],
    ['a pair of tags, the second cut off in its name', 'Add a note on osmosis', '<title>Osmosis</tit', 'Osmosis'],
    ['a pair of tags, the second cut off before its name', 'Add a note on osmosis', '<title>Osmosis</', 'Osmosis'],
    ['a type before the start of a closing tag', 'Explain generics', 'How List<String> works</', 'How List<String> works'],
    ['a type asked about, before the start of a closing tag', 'What is <T> in Java?', 'Using <T> in Java</', 'Using <T> in Java'],
    ['a tag asked about, before one the model closed', 'What does <div> do?', 'Using <div> in HTML</div>', 'Using <div> in HTML'],
    ['a comparison', 'What does a < b mean?', 'What does a < b mean', 'What does a < b mean'],
    ['a type', 'Explain generics in Java', 'How List<String> works in Java', 'How List<String> works in Java'],
    ['a tag asked about', 'What does </div> do in HTML?', 'What </div> does in HTML', 'What </div> does in HTML'],
    ['a pair of tags asked about', 'When do I use <b>bold</b>?', 'Using <b>bold</b> in HTML', 'Using <b>bold</b> in HTML'],
    ['nothing but a tag', 'Osmosis', '</messenger>', 'Osmosis'],
  ])('names a thread without what the model leaves of a tag, and with a < of its own: %s', async (_, message, title, want) => {
    reply('/ai/completion', completionReply(title));

    expect(await threadTitle(context.ai, message)).toBe(want);
  });

  it("names a thread with the model's title, or the start of the message when it gives none", async () => {
    reply('/ai/completion', completionReply('  Azure VMs  '));
    reply('/ai/completion', completionReply(''));

    expect(await threadTitle(context.ai, 'What are Azure VMs?')).toBe('Azure VMs');
    expect(await threadTitle(context.ai, 'x'.repeat(90))).toBe(`${'x'.repeat(77)}...`);
    expect(ai.sent[0]!.body.preset).toBe('thread-title');
  });
});

describe('sendMessage input validation', () => {
  it('rejects an empty message', async () => {
    await expect(agent.sendMessage('', 'thread-1')).rejects.toThrow('Message must not be empty');
  });

  it('rejects a whitespace-only message', async () => {
    await expect(agent.sendMessage('   ', 'thread-1')).rejects.toThrow('Message must not be empty');
  });

  it('rejects an empty or whitespace-only threadId', async () => {
    await expect(agent.sendMessage('Hello', '')).rejects.toThrow('threadId must not be empty');
    await expect(agent.sendMessage('Hello', '   ')).rejects.toThrow('threadId must not be empty');
  });
});
