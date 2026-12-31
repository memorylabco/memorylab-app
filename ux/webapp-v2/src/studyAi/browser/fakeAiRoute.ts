import type { BrowserContext, Route } from '@playwright/test';

type ToolCall = { id: string; name: string; arguments: string };
type Message = { role: string; content?: string; toolCallId?: string; toolCalls?: ToolCall[] };
type Tool = { name: string; description: string; parameters: string };

export type AiRequest = { path: string; body: { messages: Message[]; tools?: Tool[]; preset?: string } };

type Reply = { kind: 'stream'; content: string[]; toolCalls?: ToolCall[]; from?: Promise<void> } | { kind: 'held'; release: Promise<void> };

const API = 'http://localhost:7072/api';
const STREAM = '/ai/completion/stream';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type, x-user-auth',
};

const isString = (value: unknown) => typeof value === 'string';

const accepted = (body: any): body is AiRequest['body'] =>
  Array.isArray(body?.messages) &&
  body.messages.length > 0 &&
  body.messages.every((m: any) => isString(m?.role) && (m.content === undefined || isString(m.content))) &&
  (body.tools === undefined || body.tools.every((t: any) => [t?.name, t?.description, t?.parameters].every(isString)));

/**
 * The content API's completion endpoints, served to the page as a route: each request it would accept gets the next
 * reply queued for it, and a tool call is refused unless the request offers that tool.
 */
export async function fakeAiRoute(context: BrowserContext, token: string) {
  const queued: Reply[] = [];
  const sent: AiRequest[] = [];
  const holds: { route: Route; release: () => void }[] = [];

  await context.route(`${API}/ai/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname.replace(/^\/api/, '');
    const body = request.postDataJSON();
    if (request.method() !== 'POST' || !accepted(body)) return route.fulfill({ status: 400, headers: cors });
    if ((await request.headerValue('x-user-auth')) !== token) return route.fulfill({ status: 401, headers: cors });
    sent.push({ path, body });
    // Only the agent's replies are queued; a thread's title falls back to its first message.
    if (path !== STREAM) return route.fulfill({ status: 500, headers: cors, body: 'No title' });

    const next = queued.shift();
    if (!next) return route.fulfill({ status: 500, headers: cors, body: 'No reply queued' });
    if (next.kind === 'held') {
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      holds.push({ route, release });
      await Promise.race([released, next.release]);
      return;
    }
    await next.from;
    const unoffered = (next.toolCalls ?? []).filter((call) => !body.tools?.some((tool) => tool.name === call.name));
    if (unoffered.length) return route.fulfill({ status: 500, headers: cors, body: 'Tool not offered' });
    const events = [
      ...next.content.map((token) => `data: ${JSON.stringify(token)}\n\n`),
      ...(next.toolCalls ? [`data: ${JSON.stringify({ __tool_calls: next.toolCalls })}\n\n`] : []),
      'data: [DONE]\n\n',
    ];
    return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream' }, body: events.join('') });
  });

  return {
    sent,
    stream: () => sent.filter((request) => request.path === STREAM),
    reply(content: string | string[]) {
      queued.push({ kind: 'stream', content: [content].flat() });
    },
    callTools(toolCalls: ToolCall[]) {
      queued.push({ kind: 'stream', content: [], toolCalls });
    },
    /** A reply that comes once the function returned is called. */
    replyLater(content: string) {
      let send!: () => void;
      queued.push({ kind: 'stream', content: [content], from: new Promise((resolve) => (send = resolve)) });
      return send;
    },
    /** A reply that never comes, as a model still generating; `drop()` cuts its connection. */
    hold() {
      queued.push({ kind: 'held', release: new Promise(() => {}) });
    },
    async drop() {
      for (const held of holds.splice(0)) {
        await held.route.abort('internetdisconnected').catch(() => {});
        held.release();
      }
    },
  };
}
