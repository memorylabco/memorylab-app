// @vitest-environment node
import { createDocument, deleteDocument, getDocument, openDatabase, saveAgentCheckpointWrites, storePull, syncContent, type Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import { contentServer, serverRequest } from '@memorylab/storage/test/contentServer';
import Sqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';

import { createStudyAgent } from './agent';
import type { AgentContext } from './context';
import { databaseStorage } from './storage';
import { streamReply } from './test/fakeAiEndpoint';
import phoneThread from './test/phoneThread.json';
import unreviewedChangeThread from './test/unreviewedChangeThread.json';
import { ai, context, db, reply, seed, seedDeck, seedDeckOfAnotherUser, seedNote, signIn, startThread, useAgentHarness, userId } from './test/harness';
import type { QuizRecord } from './quizRecord';
import { WRITE_TOOLS } from './tools';
import type { InterruptPayload, Message } from './types';

useAgentHarness();

const STREAM = '/ai/completion/stream';

const drafter = () => createStudyAgent(context, { drafting: true });

let calls = 0;
const draftCall = (args: Record<string, unknown>) => ({ id: `call_${++calls}`, name: 'draft_note', arguments: JSON.stringify({ subject: 'English vocabulary', deckId: null, deckSubject: null, deckFits: typeof args.deckId === 'string', ...args }) });

const ubiquitous = {
  title: 'Ubiquitous',
  content: '*Adjective.* Found everywhere. "Phones are ubiquitous."',
  flashcard: { front: 'What does "ubiquitous" mean?', back: 'Found everywhere', hint: 'Think "everywhere".' },
};

const card = (title: string) => ({ flashcard: { front: `What does "${title}" mean?`, back: `${title}, defined.`, hint: '' } });

const drafts = (history: Message[]) =>
  history.flatMap((message) => (message.role === 'assistant' ? [message.drafts ?? []] : []));

// The answer the model was sent for a tool call.
const answerTo = (id: string) =>
  ai.sent.flatMap((request) => request.body.messages).find((message) => message.role === 'tool' && message.toolCallId === id)?.content;

const notes = () => db.select().from(schema.content).all().filter((row) => row.contentType === 'note');

describe('an agent made for drafting', () => {
  it('offers the model draft_note, start_quiz and the tools that read, none that changes notes, under the phone-agent preset', async () => {
    reply(STREAM, streamReply({ content: 'Plants make sugar from light.' }));

    await drafter().sendMessage('What is photosynthesis?', await startThread());

    expect(ai.sent[0]!.body.preset).toBe('phone-agent');
    expect(ai.sent[0]!.body.tools!.map((tool) => tool.name)).toEqual([
      'search_notes',
      'get_topics',
      'get_decks',
      'get_pages',
      'get_notes_by_topic',
      'get_notes_by_deck',
      'get_notes_by_id',
      'get_tags',
      'find_related_notes',
      'ask_user',
      'draft_note',
      'start_quiz',
    ]);
  });

  it('is offered the tools that change notes it is given, and makes a change only once it is approved', async () => {
    const id = seedNote({ title: 'Osmosis', tags: [] });
    const agent = createStudyAgent(context, { drafting: true, writes: ['update_note'] });
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_tag', name: 'update_note', arguments: JSON.stringify({ id, addTags: ['cells'] }) }] }));
    let review: InterruptPayload | undefined;
    await agent.sendMessage('Tag osmosis', threadId, { onInterrupt: (stop) => (review = stop) });
    expect(ai.sent[0]!.body.tools!.map((tool) => tool.name).filter((name) => WRITE_TOOLS.has(name))).toEqual(['update_note']);
    expect(getDocument(db, userId!, id)!.tags).toEqual([]);
    reply(STREAM, streamReply({ content: 'Tagged.' }));

    await agent.resume(threadId, { approvedActions: review!.type === 'operation-review' ? review!.value.actions : [] });

    expect(getDocument(db, userId!, id)!.tags).toEqual(['cells']);
  });

  it('makes a new note proposed on the web once it is approved, though it is not offered create_note', async () => {
    const web = createStudyAgent(context);
    const threadId = await startThread();
    const args = { title: 'Spindles', content: 'Bursts.', deckId: null, deckTitle: null };
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_make', name: 'create_note', arguments: JSON.stringify(args) }] }));
    await web.sendMessage('Add spindles', threadId);
    const phone = createStudyAgent(context, { drafting: true, writes: ['update_note'] });
    const review = await phone.pendingQuestion(threadId);
    reply(STREAM, streamReply({ content: 'Added.' }));

    await phone.resume(threadId, { approvedActions: review!.type === 'operation-review' ? review!.value.actions : [] }, { question: review });

    expect(notes().map((row) => row.document.title)).toEqual(['Spindles']);
  });

  /** A model that asks for these tools whatever it is offered, as the API passes on, then answers "Done.". */
  function heedless(...toolCalls: { id: string; name: string; args: Record<string, unknown> }[]) {
    const answers: Record<string, string> = {};
    const stream: AgentContext['ai']['stream'] = async ({ messages }) => {
      for (const message of messages) if (message.role === 'tool') answers[message.toolCallId!] = message.content!;
      if (messages.at(-1)!.role !== 'user' || Object.keys(answers).length > 0) return { content: 'Done.', toolCalls: null };
      return { content: '', toolCalls: toolCalls.map(({ id, name, args }) => ({ id, name, arguments: JSON.stringify(args) })) };
    };
    return { answers, context: { ...context, ai: { ...context.ai, stream } } };
  }

  it.each<[string, Parameters<typeof createStudyAgent>[1]]>([
    ['a drafting agent', { drafting: true, writes: ['update_note'] }],
    ['an agent that changes nothing', { writes: false }],
  ])('neither proposes nor makes a change with a tool the model was not offered, in %s', async (_, options) => {
    const model = heedless({ id: 'call_make', name: 'create_note', args: { title: 'Spindles', content: 'Bursts.', deckId: null, deckTitle: null } });
    const agent = createStudyAgent(model.context, options);
    const threadId = await startThread();

    expect(await agent.sendMessage('Add spindles', threadId)).toBe('Done.');

    expect(notes()).toEqual([]);
    expect(model.answers.call_make).toMatch(/^Tool error: Nothing was changed: create_note isn’t offered here\./);
  });

  it('proposes only the changes it offers, of those in one turn', async () => {
    const id = seedNote({ title: 'Osmosis', tags: [] });
    const model = heedless({ id: 'call_delete', name: 'delete_note', args: { id } }, { id: 'call_tag', name: 'update_note', args: { id, addTags: ['cells'] } });
    const agent = createStudyAgent(model.context, { drafting: true, writes: ['update_note'] });
    const threadId = await startThread();
    await agent.sendMessage('Tidy osmosis', threadId);
    const review = await agent.pendingQuestion(threadId);
    expect(review).toMatchObject({ type: 'operation-review', total: 1, value: { actions: [{ type: 'update_note' }] } });

    await agent.resume(threadId, { approvedActions: review!.type === 'operation-review' ? review!.value.actions : [] });

    expect(getDocument(db, userId!, id)).toMatchObject({ tags: ['cells'], _deleted: false });
    expect(model.answers.call_delete).toMatch(/^Tool error: Nothing was changed: delete_note isn’t offered here\./);
  });

  it('makes no change that an earlier release left unreviewed beside a question, once that is answered', async () => {
    const { thread, writes } = unreviewedChangeThread;
    createDocument(db, { id: 'n-osmosis', userId: userId!, contentType: 'note', title: 'Osmosis', content: 'Water.' });
    storePull(db, userId!, [{ ...thread, userId: userId!, serverEtag: '"1"' } as never], { token: 'save-1' });
    saveAgentCheckpointWrites(db, userId!, writes);
    const agent = createStudyAgent(context, { drafting: true, writes: ['update_note', 'delete_note'] });
    const question = await agent.pendingQuestion(thread.id);
    expect(question).toMatchObject({ type: 'clarification', value: [{ question: 'Which deck?' }] });
    reply(STREAM, streamReply({ content: 'Filed.' }));

    expect(await agent.resume(thread.id, ['Biology'], { question })).toBe('Filed.');

    expect(getDocument(db, userId!, 'n-osmosis')).toMatchObject({ _deleted: false });
    expect(answerTo('call_delete')).toMatch(/^Tool error: Nothing was changed: the user wasn’t shown this/);
  });

  it("answers a question from the user's notes, and says which it read", async () => {
    const id = seedNote({ title: 'Osmosis', content: 'Water crosses a membrane.' });
    const agent = drafter();
    const threadId = await startThread();
    const search = { id: 'call_search', name: 'search_notes', arguments: JSON.stringify({ query: 'osmosis' }) };
    reply(STREAM, streamReply({ toolCalls: [search] }));
    reply(STREAM, streamReply({ content: 'Your note says water crosses a membrane.' }));

    expect(await agent.sendMessage('What do my notes say about osmosis?', threadId)).toBe('Your note says water crosses a membrane.');

    expect(answerTo('call_search')).toContain('Water crosses a membrane.');
    expect((await agent.threadHistory(threadId)).at(-1)).toMatchObject({ role: 'assistant', read: [{ id, title: 'Osmosis' }] });
  });

  it('fails when the model neither answers nor drafts, but not when it only drafts', async () => {
    const agent = drafter();
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [draftCall(ubiquitous)] }));
    reply(STREAM, streamReply({ content: '' }));
    await agent.sendMessage('Add the word ubiquitous', threadId);
    reply(STREAM, streamReply({ content: '' }));

    await expect(agent.sendMessage('What does it mean?', threadId)).rejects.toThrow();
  });

  it('goes on with a conversation begun when it only drafted notes', async () => {
    signIn(phoneThread.userId);
    storePull(db, phoneThread.userId, [{ ...phoneThread, serverEtag: '"1"' } as never], { token: 'save-1' });
    const agent = drafter();
    reply(STREAM, streamReply({ content: 'It means found everywhere.' }));

    expect(await agent.sendMessage('What does it mean?', phoneThread.id)).toBe('It means found everywhere.');

    expect(await agent.threadHistory(phoneThread.id)).toEqual([
      { role: 'user', content: 'Add the word ubiquitous' },
      expect.objectContaining({ content: 'Drafted a note on ubiquitous.', drafts: [expect.objectContaining({ title: 'Ubiquitous', status: 'saved' })] }),
      { role: 'user', content: 'What does it mean?' },
      expect.objectContaining({ role: 'assistant', content: 'It means found everywhere.' }),
    ]);
  });
});

describe('a draft_note call', () => {
  it("saves nothing and stops for no review, and tells the model the draft's id", async () => {
    const agent = drafter();
    const threadId = await startThread();
    const call = draftCall(ubiquitous);
    reply(STREAM, streamReply({ toolCalls: [call] }));
    reply(STREAM, streamReply({ content: 'Drafted a note on ubiquitous.' }));
    let interrupted = false;
    let applied = false;

    const answer = await agent.sendMessage('Add the word ubiquitous', threadId, {
      onInterrupt: () => (interrupted = true),
      onApplied: () => (applied = true),
    });

    expect(answer).toBe('Drafted a note on ubiquitous.');
    expect(interrupted).toBe(false);
    expect(applied).toBe(false);
    expect(notes()).toEqual([]);
    const [draft] = drafts(await agent.threadHistory(threadId))[0]!;
    expect(JSON.parse(answerTo(call.id)!)).toMatchObject({ id: draft!.id });
  });

  it('gives the model the reason when its arguments are refused, and makes no draft', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const call = draftCall({ title: 'Ubiquitous' });
    reply(STREAM, streamReply({ toolCalls: [call] }));
    reply(STREAM, streamReply({ content: 'Sorry.' }));

    await agent.sendMessage('Add the word ubiquitous', threadId);

    expect(answerTo(call.id)).toMatch(/^Tool error: /);
    expect(drafts(await agent.threadHistory(threadId))).toEqual([[]]);
  });

  it('makes no draft with both a flashcard and a cloze, or neither, or a cloze without a blank, and tells the model why', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const both = draftCall({ ...ubiquitous, cloze: { text: 'Phones are {{ubiquitous}}.' } });
    const neither = draftCall({ title: 'Ubiquitous', content: 'Found everywhere.' });
    const unblanked = draftCall({ title: 'Ubiquitous', content: 'Found everywhere.', cloze: { text: 'Phones are ubiquitous.' } });
    reply(STREAM, streamReply({ toolCalls: [both, neither, unblanked] }));
    reply(STREAM, streamReply({ content: 'Sorry.' }));

    await agent.sendMessage('Add the word ubiquitous', threadId);

    expect(answerTo(both.id)).toMatch(/^Tool error: .*flashcard or a cloze/);
    expect(answerTo(neither.id)).toMatch(/^Tool error: .*flashcard or a cloze/);
    expect(answerTo(unblanked.id)).toMatch(/^Tool error: .*\{\{/);
    expect(drafts(await agent.threadHistory(threadId))).toEqual([[]]);
  });

  it('drafts a cloze whose blank is a formula with braces in it', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const cloze = { text: 'Half is {{$\\frac{1}{2}$}}.' };
    reply(STREAM, streamReply({ toolCalls: [draftCall({ title: 'Half', content: 'A fraction.', cloze })] }));
    reply(STREAM, streamReply({ content: 'Drafted it.' }));

    await agent.sendMessage('Add a cloze on a half', threadId);

    expect(drafts(await agent.threadHistory(threadId))).toMatchObject([[{ cloze }]]);
  });
});

describe("a drafting thread's history", () => {
  it('shows each draft in the reply that made it, with its id, title, content, deck, tags and card', async () => {
    const deck = seedDeck('English words');
    seedNote({ tags: ['vocabulary', 'adjective'] });
    const agent = drafter();
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [draftCall({ ...ubiquitous, deckId: deck, tags: ['vocabulary', 'adjective'] })] }));
    reply(STREAM, streamReply({ content: 'Drafted ubiquitous.' }));
    await agent.sendMessage('Add the word ubiquitous', threadId);
    const cloze = { title: 'Paris', content: 'The capital of France.', cloze: { text: 'The capital of France is {{Paris}}.' } };
    reply(STREAM, streamReply({ toolCalls: [draftCall(cloze)] }));
    reply(STREAM, streamReply({ content: 'Drafted a cloze.' }));

    await agent.sendMessage('Add a cloze on the capital of France', threadId);

    const history = await agent.threadHistory(threadId);
    expect(history).toEqual([
      { role: 'user', content: 'Add the word ubiquitous' },
      {
        role: 'assistant',
        content: 'Drafted ubiquitous.',
        drafts: [{ id: expect.any(String), ...ubiquitous, deckId: deck, tags: ['vocabulary', 'adjective'], status: 'drafted' }],
      },
      { role: 'user', content: 'Add a cloze on the capital of France' },
      {
        role: 'assistant',
        content: 'Drafted a cloze.',
        drafts: [{ id: expect.any(String), ...cloze, deckId: null, tags: [], status: 'drafted' }],
      },
    ]);
  });

  it('shows one draft for each thing asked for, each with its own id', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const words = ['Ephemeral', 'Laconic', 'Sanguine'];
    reply(STREAM, streamReply({ toolCalls: words.map((title) => draftCall({ title, content: `${title}, defined.`, ...card(title) })) }));
    reply(STREAM, streamReply({ content: 'Drafted three notes.' }));

    await agent.sendMessage('Add these: ephemeral, laconic, sanguine', threadId);

    const [made] = drafts(await agent.threadHistory(threadId));
    expect(made!.map((draft) => draft.title)).toEqual(words);
    expect(new Set(made!.map((draft) => draft.id)).size).toBe(3);
  });
});

describe('a draft given a deck', () => {
  it("has no deck when the deck isn't one of the user's", async () => {
    const theirs = seedDeckOfAnotherUser();
    const note = seedNote({ title: 'Not a deck' });
    const agent = drafter();
    const threadId = await startThread();
    reply(
      STREAM,
      streamReply({
        toolCalls: [
          draftCall({ ...ubiquitous, deckId: theirs }),
          draftCall({ ...ubiquitous, deckId: 'no-such-deck' }),
          draftCall({ ...ubiquitous, deckId: note }),
        ],
      }),
    );
    reply(STREAM, streamReply({ content: 'Drafted.' }));

    await agent.sendMessage('Add the word ubiquitous', threadId);

    expect(drafts(await agent.threadHistory(threadId))[0]!.map((draft) => draft.deckId)).toEqual([null, null, null]);
  });
});

describe('a draft in the deck nearest its subject', () => {
  async function draftedIn(deckFits: boolean) {
    const agent = drafter();
    const threadId = await startThread();
    const deckId = seedDeck('How Memory Works');
    const call = draftCall({ ...ubiquitous, deckId, deckSubject: 'How memory works', deckFits });
    reply(STREAM, streamReply({ toolCalls: [call] }));
    reply(STREAM, streamReply({ content: 'Drafted it.' }));
    await agent.sendMessage('Add the word ubiquitous', threadId);
    const draft = drafts(await agent.threadHistory(threadId))[0]![0]!;
    return { deckId, draft, told: JSON.parse(answerTo(call.id)!) as { deck: string } };
  }

  it('is in no deck when the model says that deck doesn’t fit it, and the model is told so', async () => {
    const { draft, told } = await draftedIn(false);

    expect(draft.deckId).toBeNull();
    expect(told.deck).toMatch(/no deck/);
  });

  it('is in that deck when the model says it fits', async () => {
    const { deckId, draft, told } = await draftedIn(true);

    expect(draft.deckId).toBe(deckId);
    expect(told.deck).toBe('How Memory Works');
  });

  it('is asked for again when the model doesn’t say whether it fits', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const call = draftCall({ ...ubiquitous, deckFits: undefined });
    reply(STREAM, streamReply({ toolCalls: [call] }));
    reply(STREAM, streamReply({ content: 'Let me fix that.' }));

    await agent.sendMessage('Add the word ubiquitous', threadId);

    expect(answerTo(call.id)).toMatch(/^Tool error: .*deckFits/s);
    expect(drafts(await agent.threadHistory(threadId)).flat()).toEqual([]);
  });
});

describe('the decks an agent made for drafting is given', () => {
  async function decksGiven(args: Record<string, unknown>) {
    const topicId = seed({ contentType: 'topic', title: 'Science' });
    seedDeck('How Memory Works', { topicId });
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_decks', name: 'get_decks', arguments: JSON.stringify(args) }] }));
    reply(STREAM, streamReply({ content: 'Those are your decks.' }));
    await drafter().sendMessage('Which decks do I have?', await startThread());
    return JSON.parse(answerTo('call_decks')!) as Record<string, unknown>[];
  }

  it('name no topic, as the model files a note in a deck for the topic it is in', async () => {
    expect(await decksGiven({})).toEqual([{ id: expect.any(String), title: 'How Memory Works', description: null }]);
  });

  it('name the topic each is in when the model asks for it', async () => {
    expect(await decksGiven({ withTopics: true })).toEqual([expect.objectContaining({ title: 'How Memory Works', topicId: expect.any(String), topic: 'Science' })]);
  });
});

describe('a draft given tags', () => {
  it("keeps only the tags the user's notes already have", async () => {
    seedNote({ tags: ['vocabulary'] });
    seedNote({ tags: ['archived-only'], isArchived: true });
    const agent = drafter();
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [draftCall({ ...ubiquitous, tags: ['vocabulary', 'exam', 'archived-only'] })] }));
    reply(STREAM, streamReply({ content: 'Drafted.' }));

    await agent.sendMessage('Add ubiquitous, and tag it exam', threadId);

    expect(drafts(await agent.threadHistory(threadId))[0]![0]!.tags).toEqual(['vocabulary']);
  });
});

describe('a draft_note call that replaces an earlier draft', () => {
  async function draftUbiquitous(agent: ReturnType<typeof drafter>, threadId: string) {
    reply(STREAM, streamReply({ toolCalls: [draftCall(ubiquitous)] }));
    reply(STREAM, streamReply({ content: 'Drafted ubiquitous.' }));
    await agent.sendMessage('Add the word ubiquitous', threadId);
    return drafts(await agent.threadHistory(threadId))[0]![0]!.id;
  }

  it('shows in the new reply as that draft, updated, with its own id, and the earlier reply keeps the draft it made', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const id = await draftUbiquitous(agent, threadId);
    const simpler = { ...ubiquitous, content: 'Everywhere.', replaces: id };
    const call = draftCall(simpler);
    reply(STREAM, streamReply({ toolCalls: [call] }));
    reply(STREAM, streamReply({ content: 'Made it simpler.' }));

    await agent.sendMessage('Simpler', threadId);

    const [first, second] = drafts(await agent.threadHistory(threadId));
    expect(first).toEqual([expect.objectContaining({ id, content: ubiquitous.content })]);
    expect(second).toEqual([expect.objectContaining({ replaces: id, content: 'Everywhere.', status: 'drafted' })]);
    expect(second![0]!.id).not.toBe(id);
    expect(JSON.parse(answerTo(call.id)!)).toMatchObject({ id: second![0]!.id });
  });

  // Drafts ubiquitous, then replaces it in the same answer, once the first call's answer has given its id.
  async function draftAndReplaceInOneAnswer(agent: ReturnType<typeof drafter>, threadId: string) {
    const first = draftCall(ubiquitous);
    reply(STREAM, streamReply({ toolCalls: [first] }));
    reply(STREAM, {
      response: () => {
        const { id } = JSON.parse(answerTo(first.id)!) as { id: string };
        return streamReply({ toolCalls: [draftCall({ ...ubiquitous, content: 'Everywhere.', replaces: id })] }).response as Response;
      },
      calls: ['draft_note'],
    });
    reply(STREAM, streamReply({ content: 'Drafted.' }));
    await agent.sendMessage('Add the word ubiquitous, simply', threadId);
    return (JSON.parse(answerTo(first.id)!) as { id: string }).id;
  }

  it('shows once in the reply that made both', async () => {
    const agent = drafter();
    const threadId = await startThread();

    await draftAndReplaceInOneAnswer(agent, threadId);

    const made = drafts(await agent.threadHistory(threadId));
    expect(made).toEqual([[expect.objectContaining({ content: 'Everywhere.' })]]);
    expect(made[0]![0]).not.toHaveProperty('replaces');
  });

  it('shows once, as last revised, when a later reply replaces it twice', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const id = await draftUbiquitous(agent, threadId);
    reply(
      STREAM,
      streamReply({
        toolCalls: [
          draftCall({ ...ubiquitous, content: 'Everywhere.', replaces: id }),
          draftCall({ ...ubiquitous, content: '**Everywhere.**', replaces: id }),
        ],
      }),
    );
    reply(STREAM, streamReply({ content: 'Made it simpler.' }));

    await agent.sendMessage('Simpler, in bold', threadId);

    const [, second] = drafts(await agent.threadHistory(threadId));
    expect(second).toEqual([expect.objectContaining({ replaces: id, content: '**Everywhere.**' })]);
  });

  it('replaces the version shown when a later reply names the one it took the place of', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const hidden = await draftAndReplaceInOneAnswer(agent, threadId);
    const shown = drafts(await agent.threadHistory(threadId))[0]![0]!.id;
    reply(STREAM, streamReply({ toolCalls: [draftCall({ ...ubiquitous, content: 'Seen everywhere.', replaces: hidden })] }));
    reply(STREAM, streamReply({ content: 'Changed it.' }));

    await agent.sendMessage('Say seen', threadId);

    const [, second] = drafts(await agent.threadHistory(threadId));
    expect(second).toEqual([expect.objectContaining({ replaces: shown, content: 'Seen everywhere.' })]);
  });

  it("is a new draft when what it replaces isn't a draft in the thread", async () => {
    const agent = drafter();
    const threadId = await startThread();
    const id = await draftUbiquitous(agent, threadId);
    reply(STREAM, streamReply({ toolCalls: [draftCall({ title: 'Laconic', content: 'Brief.', ...card('Laconic'), replaces: 'no-such-draft' })] }));
    reply(STREAM, streamReply({ content: 'Drafted laconic.' }));

    await agent.sendMessage('Add laconic', threadId);

    const [, second] = drafts(await agent.threadHistory(threadId));
    expect(second).toEqual([expect.objectContaining({ title: 'Laconic' })]);
    expect([id, 'no-such-draft']).not.toContain(second![0]!.id);
    expect(second![0]).not.toHaveProperty('replaces');
  });
});

describe('what the user did with each draft', () => {
  async function draftThree(agent: ReturnType<typeof drafter>, threadId: string) {
    const words = ['Ephemeral', 'Laconic', 'Sanguine'];
    reply(STREAM, streamReply({ toolCalls: words.map((title) => draftCall({ title, content: `${title}, defined.`, ...card(title) })) }));
    reply(STREAM, streamReply({ content: 'Drafted three notes.' }));
    await agent.sendMessage('Add these: ephemeral, laconic, sanguine', threadId);
    return drafts(await agent.threadHistory(threadId))[0]!.map((draft) => draft.id);
  }

  it('is kept in the thread, which shows each saved draft with its note, and each removed one, when it opens again', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const [ephemeral, laconic, sanguine] = await draftThree(agent, threadId);

    await agent.markDraft(threadId, ephemeral!, { status: 'saved', noteId: 'note-1' });
    await agent.markDraft(threadId, laconic!, { status: 'removed' });

    const reopened = drafter();
    const [made] = drafts(await reopened.threadHistory(threadId));
    expect(made).toEqual([
      expect.objectContaining({ id: ephemeral, status: 'saved', noteId: 'note-1' }),
      expect.objectContaining({ id: laconic, status: 'removed' }),
      expect.objectContaining({ id: sanguine, status: 'drafted' }),
    ]);
    expect(made!.slice(1).map((draft) => 'noteId' in draft)).toEqual([false, false]);
  });

  it('can be undone, leaving the draft as drafted', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const [ephemeral] = await draftThree(agent, threadId);
    await agent.markDraft(threadId, ephemeral!, { status: 'saved', noteId: 'note-1' });

    await agent.markDraft(threadId, ephemeral!, { status: 'drafted' });

    const [made] = drafts(await agent.threadHistory(threadId));
    expect(made![0]).toMatchObject({ id: ephemeral, status: 'drafted' });
    expect(made![0]).not.toHaveProperty('noteId');
  });

  it('is told to the model with the next message', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const [ephemeral, laconic] = await draftThree(agent, threadId);
    await agent.markDraft(threadId, ephemeral!, { status: 'saved', noteId: 'note-1' });
    await agent.markDraft(threadId, laconic!, { status: 'removed' });
    reply(STREAM, streamReply({ content: 'Done.' }));

    await agent.sendMessage('Simpler', threadId);

    const said = ai.sent.at(-1)!.body.messages.slice(-3);
    expect(said).toEqual([
      { role: 'user', content: expect.stringMatching(/Ephemeral.*saved.*"note-1"/) },
      { role: 'user', content: expect.stringMatching(/Laconic.*removed/) },
      { role: 'user', content: 'Simpler' },
    ]);
  });

  async function simplerEphemeral(agent: ReturnType<typeof drafter>, threadId: string, ephemeral: string) {
    reply(STREAM, streamReply({ toolCalls: [draftCall({ title: 'Ephemeral', content: 'Brief.', ...card('Ephemeral'), replaces: ephemeral })] }));
    reply(STREAM, streamReply({ content: 'Made it simpler.' }));
    await agent.sendMessage('Simpler', threadId);
    return drafts(await agent.threadHistory(threadId))[1]![0]!.id;
  }

  it('applies to the draft as the user saw it, not to a version the model made after', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const [ephemeral] = await draftThree(agent, threadId);
    await agent.markDraft(threadId, ephemeral!, { status: 'saved', noteId: 'note-1' });

    await simplerEphemeral(agent, threadId, ephemeral!);

    const [first, second] = drafts(await agent.threadHistory(threadId));
    expect(first![0]).toMatchObject({ id: ephemeral, status: 'saved', noteId: 'note-1' });
    expect(second).toEqual([expect.objectContaining({ replaces: ephemeral, content: 'Brief.', status: 'drafted' })]);
  });

  it('applies to the earlier version it names once the model has made a later one, and stays so when the thread opens again', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const [ephemeral, laconic] = await draftThree(agent, threadId);
    await agent.markDraft(threadId, ephemeral!, { status: 'saved', noteId: 'note-1' });
    const simpler = await simplerEphemeral(agent, threadId, ephemeral!);

    await agent.markDraft(threadId, ephemeral!, { status: 'drafted' });
    await agent.markDraft(threadId, laconic!, { status: 'saved', noteId: 'note-2' });

    const [first, second] = drafts(await drafter().threadHistory(threadId));
    expect(first!.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: ephemeral, status: 'drafted' },
      { id: laconic, status: 'saved' },
      expect.objectContaining({ status: 'drafted' }),
    ]);
    expect(second).toEqual([expect.objectContaining({ id: simpler, status: 'drafted' })]);
  });

  it("can't be kept for a draft the thread doesn't have", async () => {
    const agent = drafter();
    const threadId = await startThread();
    await draftThree(agent, threadId);

    await expect(agent.markDraft(threadId, 'no-such-draft', { status: 'removed' })).rejects.toThrow('no-such-draft');
  });
});

describe('a draft saved as a note that its thread was not told of, as when the app closed', () => {
  async function savedUntold(note: Record<string, unknown> = {}) {
    const agent = drafter();
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [draftCall(ubiquitous)] }));
    reply(STREAM, streamReply({ content: 'Drafted.' }));
    await agent.sendMessage('Add ubiquitous', threadId);
    const draftId = drafts(await agent.threadHistory(threadId))[0]![0]!.id;
    return { threadId, draftId, noteId: seedNote({ title: 'Ubiquitous (adj.)', draftId, ...note }) };
  }

  const shown = async (threadId: string) => drafts(await drafter().threadHistory(threadId))[0]![0];

  it.each([
    ['', {}],
    [', archived since', { isArchived: true }],
  ])('shows as saved%s', async (_, note) => {
    const { threadId, noteId } = await savedUntold(note);

    expect(await shown(threadId)).toMatchObject({ status: 'saved', noteId });
  });

  it('shows as drafted once the note is deleted', async () => {
    const { threadId, noteId } = await savedUntold();
    expect(await shown(threadId)).toMatchObject({ status: 'saved' });

    deleteDocument(db, userId!, noteId);

    expect(await shown(threadId)).toMatchObject({ status: 'drafted' });
  });

  it('is told to the model once, with the next message', async () => {
    const { threadId, noteId } = await savedUntold({ topicId: seedDeck('Words') });
    const agent = drafter();
    reply(STREAM, streamReply({ content: 'Yes.' }));
    await agent.sendMessage('Is it in a deck?', threadId);
    reply(STREAM, streamReply({ content: 'Welcome.' }));

    await agent.sendMessage('Thanks', threadId);

    expect(ai.sent.at(-1)!.body.messages.slice(-5).map(({ content }) => content)).toEqual([
      'Drafted.',
      expect.stringMatching(new RegExp(`Ubiquitous.*saved it as the note "Ubiquitous \\(adj\\.\\)" in the deck "Words".*"${noteId}"`)),
      'Is it in a deck?',
      'Yes.',
      'Thanks',
    ]);
  });
});

describe('a thread that waits on something', () => {
  const quiz = { id: 'quiz-1', title: 'Biology', at: 1, scope: { kind: 'deck', deckId: 'd' }, questions: [] } as unknown as QuizRecord;

  async function draftThenAsk(agent: ReturnType<typeof drafter>, threadId: string) {
    reply(STREAM, streamReply({ toolCalls: [draftCall(ubiquitous)] }));
    reply(STREAM, streamReply({ content: 'Drafted.' }));
    await agent.sendMessage('Add ubiquitous', threadId);
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_ask', name: 'ask_user', arguments: '{"question":"Which deck?"}' }] }));
    await agent.sendMessage('Move it', threadId);
    const question = await agent.pendingQuestion(threadId);
    expect(question?.type).toBe('clarification');
    return { question: question!, draftId: drafts(await agent.threadHistory(threadId))[0]![0]!.id };
  }

  it.each([
    ['a draft is saved', (agent: ReturnType<typeof drafter>, threadId: string, id: string) => agent.markDraft(threadId, id, { status: 'saved', noteId: 'n1' })],
    ['a quiz is saved', (agent: ReturnType<typeof drafter>, threadId: string) => agent.recordQuiz(threadId, quiz)],
  ])('still waits for the answer to its question once %s, and goes on with it', async (_, change) => {
    const agent = drafter();
    const threadId = await startThread();
    const { question, draftId } = await draftThenAsk(agent, threadId);

    await change(agent, threadId, draftId);

    expect(await agent.pendingQuestion(threadId)).toEqual(question);
    reply(STREAM, streamReply({ content: 'Moved.' }));
    expect(await agent.resume(threadId, ['Biology'], { question })).toBe('Moved.');
    const sent = ai.sent.at(-1)!.body.messages;
    expect(sent.map((message) => message.role).slice(-4)).toEqual(['user', 'assistant', 'tool', 'user']);
    expect(sent.at(-1)!.content).toBe('[Clarification: "Which deck?" → "Biology"]');
  });

  it('keeps what was done with a draft, and a quiz saved again once', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const { draftId } = await draftThenAsk(agent, threadId);

    await agent.markDraft(threadId, draftId, { status: 'removed' });
    await agent.recordQuiz(threadId, quiz);
    await agent.recordQuiz(threadId, { ...quiz, title: 'Biology again' } as QuizRecord);

    const history = await agent.threadHistory(threadId);
    expect(drafts(history)[0]![0]).toMatchObject({ status: 'removed' });
    expect(history.filter((message) => message.role === 'quiz-summary')).toEqual([expect.objectContaining({ record: expect.objectContaining({ title: 'Biology again' }) })]);
  });

  const savedAs = (noteId: string) => expect.stringContaining(`That note's id is "${noteId}"`);

  it('tells the model with the answer to its question of a draft saved as the app closed', async () => {
    const agent = drafter();
    const threadId = await startThread();
    const { question, draftId } = await draftThenAsk(agent, threadId);
    const noteId = seedNote({ draftId });
    reply(STREAM, streamReply({ content: 'Moved.' }));

    expect(await drafter().resume(threadId, ['Biology'], { question })).toBe('Moved.');

    expect(ai.sent.at(-1)!.body.messages.map(({ content }) => content)).toContainEqual(savedAs(noteId));
  });

  it('tells the model of a draft saved as the app closed when a failed message is tried again', async () => {
    const agent = drafter();
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [draftCall(ubiquitous)] }));
    reply(STREAM, streamReply({ content: 'Drafted.' }));
    await agent.sendMessage('Add ubiquitous', threadId);
    const [draft] = drafts(await agent.threadHistory(threadId))[0]!;
    await expect(agent.sendMessage('Simpler', threadId)).rejects.toThrow();
    const noteId = seedNote({ draftId: draft!.id });
    reply(STREAM, streamReply({ content: 'Simpler now.' }));

    expect(await agent.retry(threadId, { at: (await agent.unanswered(threadId))!.at })).toBe('Simpler now.');

    const sent = ai.sent.at(-1)!.body.messages.map(({ content }) => content);
    expect(sent.slice(-2)).toEqual([savedAs(noteId), 'Simpler']);
  });

  it('can still try a message again that failed, once a draft is saved', async () => {
    const agent = drafter();
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [draftCall(ubiquitous)] }));
    reply(STREAM, streamReply({ content: 'Drafted.' }));
    await agent.sendMessage('Add ubiquitous', threadId);
    const [draft] = drafts(await agent.threadHistory(threadId))[0]!;
    await expect(agent.sendMessage('Simpler', threadId)).rejects.toThrow();
    const left = await agent.unanswered(threadId);

    await agent.markDraft(threadId, draft!.id, { status: 'saved', noteId: 'n1' });

    expect(await agent.unanswered(threadId)).toEqual(left);
    reply(STREAM, streamReply({ content: 'Simpler now.' }));
    expect(await agent.retry(threadId, { at: left!.at })).toBe('Simpler now.');
    expect(ai.sent.at(-1)!.body.messages.at(-1)).toEqual({ role: 'user', content: 'Simpler' });
  });
});

describe('a thread opened on another device while it waits', () => {
  /** The user's other device, with a database of its own, once both have synced. */
  async function elsewhere(options: Parameters<typeof createStudyAgent>[1]) {
    const server = contentServer(userId!);
    await syncContent(db, userId!, serverRequest(() => server));
    const other: Database = openDatabase(drizzle(new Sqlite(':memory:'), { schema }) as unknown as Database);
    await syncContent(other, userId!, serverRequest(() => server));
    return { other, there: createStudyAgent({ ...context, storage: databaseStorage(other) }, options) };
  }

  it('waits there for the answer to its question, and goes on with it', async () => {
    const web = createStudyAgent(context);
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_ask', name: 'ask_user', arguments: '{"question":"Which deck?"}' }] }));
    await web.sendMessage('Move it', threadId);

    const { there } = await elsewhere({ drafting: true });

    const question = await there.pendingQuestion(threadId);
    expect(question).toEqual(await web.pendingQuestion(threadId));
    expect(await there.unanswered(threadId)).toBeUndefined();
    expect(ai.sent).toHaveLength(1);
    reply(STREAM, streamReply({ content: 'Moved.' }));
    expect(await there.resume(threadId, ['Biology'], { question })).toBe('Moved.');
    expect(ai.sent.at(-1)!.body.messages.at(-1)!.content).toBe('[Clarification: "Which deck?" → "Biology"]');
  });

  it('waits there for the user to approve its changes, and makes them once approved', async () => {
    const id = seedNote({ title: 'Osmosis', tags: [] });
    const web = createStudyAgent(context);
    const threadId = await startThread();
    reply(STREAM, streamReply({ toolCalls: [{ id: 'call_tag', name: 'update_note', arguments: JSON.stringify({ id, addTags: ['cells'] }) }] }));
    await web.sendMessage('Tag it', threadId);

    const { other, there } = await elsewhere({});

    const review = await there.pendingQuestion(threadId);
    expect(review).toEqual(await web.pendingQuestion(threadId));
    expect(getDocument(other, userId!, id)!.tags).toEqual([]);
    reply(STREAM, streamReply({ content: 'Tagged.' }));
    await there.resume(threadId, { approvedActions: review!.type === 'operation-review' ? review!.value.actions : [] }, { question: review });
    expect(getDocument(other, userId!, id)!.tags).toEqual(['cells']);
  });

  it('can still try there a message again whose answer failed', async () => {
    const web = createStudyAgent(context);
    const threadId = await startThread();
    await expect(web.sendMessage('What is osmosis?', threadId)).rejects.toThrow();

    const { there } = await elsewhere({ drafting: true });

    expect(await there.pendingQuestion(threadId)).toBeUndefined();
    expect(await there.unanswered(threadId)).toMatchObject({ canRetry: true });
  });
});

describe('a drafting thread synced to the web', () => {
  it("opens in the web's Study AI with its messages and drafts, and carries on there", async () => {
    const server = contentServer(userId!);
    const agent = drafter();
    const threadId = await agent.createThread('Ubiquitous');
    reply(STREAM, streamReply({ toolCalls: [draftCall(ubiquitous)] }));
    reply(STREAM, streamReply({ content: 'Drafted ubiquitous.' }));
    await agent.sendMessage('Add the word ubiquitous', threadId);
    const draft = drafts(await agent.threadHistory(threadId))[0]![0]!;
    await agent.markDraft(threadId, draft.id, { status: 'removed' });
    await syncContent(db, userId!, serverRequest(() => server));

    const web: Database = openDatabase(drizzle(new Sqlite(':memory:'), { schema }) as unknown as Database);
    await syncContent(web, userId!, serverRequest(() => server));
    expect(getDocument(web, userId!, threadId)).toMatchObject({ contentType: 'thread' });
    const studyAi = createStudyAgent({ ...context, storage: databaseStorage(web) }, { writes: ['create_note'] });

    expect(await studyAi.threadHistory(threadId)).toEqual([
      { role: 'user', content: 'Add the word ubiquitous' },
      {
        role: 'assistant',
        content: 'Drafted ubiquitous.',
        drafts: [expect.objectContaining({ id: draft.id, title: 'Ubiquitous', status: 'removed' })],
      },
    ]);
    reply(STREAM, streamReply({ content: 'It means found everywhere.' }));
    expect(await studyAi.sendMessage('What does it mean?', threadId)).toBe('It means found everywhere.');
    expect(ai.sent.at(-1)!.body.preset).toBe('agent');
  });
});
