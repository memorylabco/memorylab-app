// A Study AI turn, bundled by the phone's Metro and run on Hermes by `npm run test:hermes`. It runs the agent on
// sql.js, the only SQLite Hermes can run without the app, and answers its requests to the content API as `fetch`.
import './phone';

import { createDocument, getDocument, openDatabase, type Database } from '@memorylab/storage';
import * as schema from '@memorylab/storage/schema';
import { drizzle } from 'drizzle-orm/sql-js';
import initSqlJs from 'sql.js/dist/sql-asm.js';

import { createStudyAgent, databaseStorage, type InterruptPayload, type Message } from '../src';
import { aiClient } from '../src/ai';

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

type Reply = { chunks: Uint8Array[]; hold?: boolean };

// Answers as expo/fetch does: a response whose body is read in chunks, and which an aborted signal stops.
function fakeContentApi(replies: Reply[]) {
  const sent: { path: string; body: { preset?: string; tools?: { name: string }[] } }[] = [];
  async function fetch(path: string, init: RequestInit) {
    sent.push({ path, body: JSON.parse(String(init.body)) });
    const reply = replies.shift();
    if (!reply) throw new Error(`No reply for ${path}`);
    const signal = init.signal;
    let next = 0;
    const read = () =>
      new Promise<{ done: boolean; value?: Uint8Array }>((resolve, reject) => {
        const aborted = () => reject(signal?.reason ?? new Error('aborted'));
        if (signal?.aborted) return aborted();
        if (next < reply.chunks.length) return setTimeout(() => resolve({ done: false, value: reply.chunks[next++] }), 1);
        if (reply.hold) return signal?.addEventListener('abort', aborted);
        resolve({ done: true });
      });
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      body: { getReader: () => ({ read, releaseLock() {} }) },
    } as unknown as Response;
  }
  return { fetch, sent };
}

const check = (ok: boolean, what: string) => {
  if (!ok) throw new Error(`Failed: ${what}`);
  print(`ok - ${what}`);
};

async function turn() {
  const SQL = await initSqlJs();
  const db = openDatabase(drizzle(new SQL.Database(), { schema }) as unknown as Database);
  const userId = 'hermes-user';
  createDocument(db, { id: 'deck-1', userId, contentType: 'deck', title: 'Cell biology' });

  const api = fakeContentApi([
    { chunks: streamed([{ __tool_calls: [{ id: 'call_1', name: 'get_decks', arguments: '{}' }] }]) },
    {
      chunks: streamed([
        {
          __tool_calls: [
            {
              id: 'call_2',
              name: 'create_note',
              arguments: JSON.stringify({ title: 'Mitochondria', content: 'Make ATP for the cell.', deckId: 'deck-1' }),
            },
          ],
        },
      ]),
    },
    { chunks: streamed(['Added ', 'a note on ', 'mitochondria — ', 'ünïcödé ✓.']) },
    { chunks: streamed(['Still ']), hold: true },
  ]);
  const agent = createStudyAgent({ storage: databaseStorage(db), userId: () => userId, ai: aiClient(api.fetch) });
  const threadId = await agent.createThread('Hermes');

  let review: InterruptPayload | undefined;
  const asked = await agent.sendMessage('Add a note on mitochondria', threadId, { onInterrupt: (payload) => (review = payload) });
  check(asked === '' && review?.type === 'operation-review', 'stops for the user to review a write');
  check(api.sent[1]!.body.tools!.some((tool) => tool.name === 'create_note'), 'offers the write tools');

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
