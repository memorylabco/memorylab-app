type ToolCall = { id: string; name: string; arguments: string };

type Message = { role: string; content?: string; toolCallId?: string; toolCalls?: ToolCall[] };

type Tool = { name: string; description: string; parameters: string };

type Capture = { kind: 'flashcard' | 'cloze' | 'pick' | null; noteId?: string; title: string; content: string; decks: { id: string; title: string }[]; tags: string[] };

export type AiRequest = {
  path: string;
  body: { messages: Message[]; tools?: Tool[]; preset?: string; capture?: Capture };
  signal?: AbortSignal;
};

export type AiReply = { response: Response | ((signal?: AbortSignal) => Response); calls: string[] };

const PATHS = ['/ai/completion', '/ai/completion/stream'];

const encoder = new TextEncoder();

const isString = (value: unknown) => typeof value === 'string';

function isObjectSchema(json: string) {
  try {
    return JSON.parse(json)?.type === 'object';
  } catch {
    return false;
  }
}

const isMessage = (m: any) =>
  isString(m?.role) &&
  (m.content === undefined || isString(m.content)) &&
  (m.role !== 'tool' || isString(m.toolCallId)) &&
  (m.toolCalls ?? []).every((c: any) => [c?.id, c?.name, c?.arguments].every(isString));

const isTool = (t: any) => [t?.name, t?.description, t?.parameters].every(isString) && isObjectSchema(t.parameters);

const isCapture = (capture: any): capture is Capture =>
  [null, 'flashcard', 'cloze', 'pick'].includes(capture?.kind) &&
  isString(capture.title) &&
  isString(capture.content) &&
  Array.isArray(capture.decks) &&
  capture.decks.every((deck: any) => isString(deck?.id) && isString(deck?.title)) &&
  Array.isArray(capture.tags) &&
  capture.tags.every(isString);

// The capture-suggest preset reads its note from `capture`, and every other preset reads `messages`.
const isAcceptedBody = (body: any): body is AiRequest['body'] =>
  body?.preset === 'capture-suggest'
    ? isCapture(body.capture)
    : Array.isArray(body?.messages) &&
      body.messages.length > 0 &&
      body.messages.every(isMessage) &&
      (body.tools === undefined || (Array.isArray(body.tools) && body.tools.every(isTool)));

function cut(bytes: Uint8Array, size: number) {
  return Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.slice(i * size, (i + 1) * size));
}

// The endpoint flushes each event as its own chunk.
export function streamReply(
  { content = '', toolCalls }: { content?: string | string[]; toolCalls?: ToolCall[] },
  { chunkSize, unfinished = false }: { chunkSize?: number; unfinished?: boolean } = {},
): AiReply {
  const events = [
    // Each token is its own event.
    ...[content].flat().filter(Boolean).map((token) => `data: ${JSON.stringify(token)}\n\n`),
    ...(toolCalls ? [`data: ${JSON.stringify({ __tool_calls: toolCalls })}\n\n`] : []),
    // The endpoint ends a reply that failed part-way without the closing event, still with status 200.
    ...(unfinished ? [] : ['data: [DONE]\n\n']),
  ];
  const chunks = chunkSize ? cut(encoder.encode(events.join('')), chunkSize) : events.map((e) => encoder.encode(e));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
  return {
    response: new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    calls: toolCalls?.map((c) => c.name) ?? [],
  };
}

/** A stream that sends its first token, then waits until `finish()` ends it as the endpoint does. */
export function finishingReply(first: string) {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const reply: AiReply = {
    calls: [],
    response: () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(first)}\n\n`));
            await finished;
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
  };
  return { reply, finish };
}

/** A stream that sends its first token, if any, and then waits, as a model still generating does, until the request is aborted. */
export function generatingReply(first?: string): AiReply {
  return {
    calls: [],
    response: (signal) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            if (first) controller.enqueue(encoder.encode(`data: ${JSON.stringify(first)}\n\n`));
            signal?.addEventListener('abort', () => controller.error(new DOMException('The request was aborted', 'AbortError')));
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
  };
}

export function completionReply(text: string): AiReply {
  return { response: Response.json({ text }), calls: [] };
}

/**
 * The content API's completion endpoints, as a `fetch` that answers only a request the API would accept, with the
 * replies queued for it. A card of a kind it picks is drafted for every note alike, as `drafts` last said, and until
 * then refused, as by an API that can't pick a kind. Those requests are kept apart, in `askedToDraft`.
 */
export function fakeAiEndpoint(baseUrl: string, token: string | ((token: string) => boolean)) {
  const accepts = typeof token === 'string' ? (sent: string) => sent === token : token;
  const queued: Record<string, AiReply[]> = {};
  const sent: AiRequest[] = [];
  const askedToDraft: Capture[] = [];
  let drafted: object | undefined;

  async function fetch(url: string, init: RequestInit = {}): Promise<Response> {
    // fetch sends nothing on a signal already aborted.
    init.signal?.throwIfAborted();
    if (!url.startsWith(baseUrl)) return new Response('Not found', { status: 404 });
    const path = url.slice(baseUrl.length);
    if (!PATHS.includes(path)) return new Response('Not found', { status: 404 });
    if (!accepts((init.headers as Record<string, string> | undefined)?.['X-USER-AUTH'] ?? '')) {
      return new Response('Unauthorized', { status: 401 });
    }
    const body = JSON.parse(String(init.body ?? 'null'));
    if (init.method !== 'POST' || !isAcceptedBody(body)) return new Response('Bad request', { status: 400 });
    if (body.capture?.kind === 'pick') {
      askedToDraft.push(body.capture);
      const nothing = { flashcard: null, cloze: null, deckId: null, tags: [] };
      return drafted ? Response.json({ text: JSON.stringify({ ...nothing, ...drafted }) }) : new Response('Bad request', { status: 400 });
    }
    sent.push({ path, body, ...(init.signal ? { signal: init.signal } : {}) });

    const next = queued[path]?.shift();
    if (!next) throw new Error(`No reply queued for ${path}`);
    // A model can call only a tool the request offers.
    const unoffered = next.calls.filter((name) => !body.tools?.some((t) => t.name === name));
    if (unoffered.length) throw new Error(`The request offers no ${unoffered.join(', ')} tool`);
    return typeof next.response === 'function' ? next.response(init.signal ?? undefined) : next.response;
  }

  return {
    fetch,
    sent,
    askedToDraft,
    drafts(card: object) {
      drafted = card;
    },
    reply(path: string, reply: AiReply) {
      (queued[path] ??= []).push(reply);
    },
  };
}
