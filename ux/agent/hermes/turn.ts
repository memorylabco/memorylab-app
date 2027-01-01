// A Study AI turn, bundled by the phone's Metro and run on Hermes by `npm run test:hermes`. It runs the agent on
// sql.js, the only SQLite Hermes can run without the app, and answers its requests to the content API below expo/fetch.
import { differences } from './phone';

import { createDocument, getDocument, openDatabase, type Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import { drizzle } from 'drizzle-orm/sql-js';
import initSqlJs from 'sql.js/dist/sql-asm.js';

import { createStudyAgent, databaseStorage, WRITE_TOOLS, type ApiFetch, type InterruptPayload, type Message } from '../src';
import { aiClient } from '../src/ai';
import { changeText } from '../src/changeLines';
import { textEdits } from '../src/textEdits';
import { answerRequests, type NativeReply } from './expoNative';

declare const print: (...values: unknown[]) => void;

type ToolCall = { id: string; name: string; arguments: string };

const encoder = new TextEncoder();

// The completion endpoint's events, cut across chunks as the network may deliver them.
function streamed(events: (string | { __tool_calls: ToolCall[] })[], chunkSize = 7) {
  const bytes = encoder.encode([...events.map((event) => `data: ${JSON.stringify(event)}\n\n`), 'data: [DONE]\n\n'].join(''));
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) chunks.push(bytes.slice(i, i + chunkSize));
  return chunks;
}

type Sent = {
  messages: { role: string; content?: string; toolCallId?: string }[];
  tools?: { name: string }[];
  preset?: string;
};

// What the model streams back, and what the request it answers must carry beyond being one the endpoint accepts.
type Reply = { chunks: Uint8Array[]; calls?: string[]; hold?: boolean; preset?: string; expects?: (body: Sent) => boolean };

const refused: NativeReply = { status: 400, body: [encoder.encode('Bad request')] };

// Sends as the app does, with its global fetch.
const send: ApiFetch = (path, init) => fetch(`https://api.test/api${path}`, init);

// Answers as the completion endpoint does, in chunks. It answers a request it wouldn't accept, or one without what its
// reply expects, with 400.
function fakeContentApi(replies: Reply[]) {
  const sent: Sent[] = [];
  answerRequests((url, init, text) => {
    const body = JSON.parse(text) as Sent;
    const reply = replies.shift();
    if (!reply) throw new Error(`No reply for ${url}`);
    const offered = (name: string) => body.tools?.some((tool) => tool.name === name) ?? false;
    const accepted =
      url === 'https://api.test/api/ai/completion/stream' &&
      init.method === 'POST' &&
      body.preset === (reply.preset ?? 'agent') &&
      body.messages.length > 0 &&
      (reply.calls ?? []).every(offered) &&
      (reply.expects?.(body) ?? true);
    if (!accepted) return refused;
    sent.push(body);
    return { status: 200, body: reply.chunks, hold: reply.hold };
  });
  return { sent };
}

// The tool's answer to the model, as the next request sends it.
const toolAnswer = (body: Sent, id: string) => body.messages.find((message) => message.role === 'tool' && message.toolCallId === id)?.content;

const check = (ok: boolean, what: string) => {
  if (!ok) throw new Error(`Failed: ${what}`);
  print(`ok - ${what}`);
};

async function turn() {
  check(differences.length === 0, ['has the globals a real build has', ...differences].join('\n'));

  const SQL = await initSqlJs();
  const db = openDatabase(drizzle(new SQL.Database(), { schema }) as unknown as Database);
  const userId = 'hermes-user';
  createDocument(db, { id: 'deck-1', userId, contentType: 'deck', title: 'Cell biology' });

  const api = fakeContentApi([
    { calls: ['get_decks'], chunks: streamed([{ __tool_calls: [{ id: 'call_1', name: 'get_decks', arguments: '{}' }] }]) },
    {
      calls: ['create_note'],
      // The model files the note under a deck only once get_decks has given it the user's.
      expects: (body) => {
        try {
          const decks = JSON.parse(toolAnswer(body, 'call_1') ?? '') as { id: string; title: string }[];
          return decks.some((deck) => deck.id === 'deck-1' && deck.title === 'Cell biology');
        } catch {
          return false;
        }
      },
      chunks: streamed([
        {
          __tool_calls: [
            {
              id: 'call_2',
              name: 'create_note',
              arguments: JSON.stringify({ title: 'Mitochondria', content: 'Make ATP for the cell.', deckId: 'deck-1', deckTitle: null }),
            },
          ],
        },
      ]),
    },
    {
      expects: (body) => toolAnswer(body, 'call_2')?.includes('Mitochondria') ?? false,
      chunks: streamed(['Added ', 'a note on ', 'mitochondria — ', 'ünïcödé ✓.']),
    },
    { chunks: streamed(['Still ']), hold: true },
  ]);
  const agent = createStudyAgent({ storage: databaseStorage(db), userId: () => userId, ai: aiClient(send), api: send });
  const threadId = await agent.createThread('Hermes');

  let review: InterruptPayload | undefined;
  const asked = await agent.sendMessage('Add a note on mitochondria', threadId, { onInterrupt: (payload) => (review = payload) });
  check(asked === '' && review?.type === 'operation-review', 'stops for the user to review a write');
  check(api.sent.length === 2, "reads the user's decks through a tool, and offers the write tools");
  const change = review?.type === 'operation-review' ? changeText(review.value.actions[0]!) : '';
  check(change === 'Create note Mitochondria in Cell biology', 'says in words what the change does');
  const edits = textEdits('Make ATP for the cell.', 'Make most of the ATP for the cell.');
  check(edits?.map((edit) => edit.kind).join() === 'same,added,same', 'marks the words an edit changes');

  let applied = 0;
  let streamedText = '';
  const answer = await agent.resume(
    threadId,
    { approvedActions: review!.type === 'operation-review' ? review!.value.actions : [] },
    { onApplied: (batch) => (applied = batch.changes.length), onToken: (token) => (streamedText += token) },
  );
  check(answer === 'Added a note on mitochondria — ünïcödé ✓.', 'streams the reply, split across chunks');
  check(streamedText === answer, 'streams each token to the screen');
  check(applied === 1, 'saves the approved change in one batch');

  const notes = db.select().from(schema.content).all().filter((row) => row.contentType === 'note');
  const note = notes[0] && getDocument(db, userId, notes[0].id);
  check(note?.title === 'Mitochondria' && note.topicId === 'deck-1', 'writes the note to the deck');

  const history: Message[] = await agent.threadHistory(threadId);
  check(
    JSON.stringify(history.map((message) => message.role)) === '["user","operation-result","assistant"]',
    "keeps the thread's history in its checkpoint",
  );

  setTimeout(() => agent.abort(), 50);
  const stopped = await agent.sendMessage('And another', threadId);
  check(stopped === 'Still ', 'stops a reply part-way when asked');

  await draft(db, userId);
}

async function draft(db: Database, userId: string) {
  const draft = { title: 'Ubiquitous', content: 'Found everywhere.', deckId: 'deck-1', flashcard: { front: 'Ubiquitous?', back: 'Found everywhere', hint: '' } };
  createDocument(db, { id: 'note-osmosis', userId, contentType: 'note', title: 'Osmosis', content: 'Water crosses a membrane.', tags: [] });
  fakeContentApi([
    {
      preset: 'phone-agent',
      calls: ['search_notes'],
      chunks: streamed([{ __tool_calls: [{ id: 'call_4', name: 'search_notes', arguments: JSON.stringify({ query: 'why osmosis works' }) }] }]),
    },
    {
      preset: 'phone-agent',
      expects: (body) => toolAnswer(body, 'call_4')?.includes('Water crosses a membrane.') ?? false,
      chunks: streamed(['Water crosses ', 'a membrane.']),
    },
    {
      preset: 'phone-agent',
      calls: ['draft_note'],
      expects: (body) => !body.tools?.some((tool) => WRITE_TOOLS.has(tool.name)),
      chunks: streamed([{ __tool_calls: [{ id: 'call_3', name: 'draft_note', arguments: JSON.stringify({ ...draft, subject: 'English vocabulary', deckSubject: 'English vocabulary', deckFits: true }) }] }]),
    },
    { preset: 'phone-agent', chunks: streamed(['Drafted ', 'ubiquitous.']) },
  ]);
  const agent = createStudyAgent({ storage: databaseStorage(db), userId: () => userId, ai: aiClient(send), api: send }, { drafting: true });
  const threadId = await agent.createThread('Hermes drafting');
  const notesBefore = db.select().from(schema.content).all().filter((row) => row.contentType === 'note').length;

  const answered = await agent.sendMessage('What do my notes say about osmosis?', threadId);
  check(answered === 'Water crosses a membrane.', "answers from the user's notes, which it searches");
  const looked = (await agent.threadHistory(threadId)).at(-1);
  check(looked?.role === 'assistant' && looked.read?.[0]?.id === 'note-osmosis', 'says which notes the answer read');

  const answer = await agent.sendMessage('Add the word ubiquitous', threadId);
  check(answer === 'Drafted ubiquitous.', 'drafts a note under the phone-agent preset, offered no tool that changes notes');
  const notesAfter = db.select().from(schema.content).all().filter((row) => row.contentType === 'note').length;
  check(notesAfter === notesBefore, 'saves nothing for a draft');

  const reply = (await agent.threadHistory(threadId)).at(-1);
  const made = reply?.role === 'assistant' ? reply.drafts?.[0] : undefined;
  check(made?.title === 'Ubiquitous' && made.deckId === 'deck-1' && made.status === 'drafted', 'shows the draft in its reply');

  await agent.markDraft(threadId, made!.id, { status: 'saved', noteId: 'note-1' });
  const saved = (await agent.threadHistory(threadId)).at(-1);
  check(saved?.role === 'assistant' && saved.drafts?.[0]?.status === 'saved', 'keeps the draft saved in the thread');
}

const finished = (code: number) => ((globalThis as { __exitCode?: number }).__exitCode = code);

turn().then(
  () => {
    print('Study AI ran a turn on Hermes.');
    finished(0);
  },
  (error: unknown) => {
    print(error instanceof Error ? `${error.message}\n${error.stack}` : String(error));
    finished(1);
  },
);
