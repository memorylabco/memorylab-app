// The content API and Firebase, as the app reaches them from the emulator. Each answers only what the real one accepts.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { completionReply, fakeAiEndpoint, streamReply } from '../../agent/src/test/fakeAiEndpoint.ts';
import { contentServer } from '../../storage/src/test/contentServer.ts';

export const draft = {
  title: 'Ubiquitous',
  content: 'Present or found everywhere.',
  deckId: null,
  flashcard: { front: 'What does "ubiquitous" mean?', back: 'Found everywhere', hint: '' },
};
export const reply = 'Here is your draft.';
export const linkCode = 'device-test-code';

type Answer = { status: number; body?: unknown };

async function bodyOf(request: IncomingMessage) {
  let text = '';
  for await (const chunk of request) text += chunk;
  return text;
}

export function fakeServices({ port, apiKey, emailLinkUrl }: { port: number; apiKey: string; emailLinkUrl: string }) {
  const user = { id: 'device-test', email: '', name: 'Device Test', picture: '', aiCredit: 10 };
  const idToken = 'device-test-id-token';
  const content = contentServer(user.id);
  const ai = fakeAiEndpoint('/api', idToken);
  const refused: string[] = [];

  function answer(path: string, key: string | null, body: any): Answer | undefined {
    switch (path) {
      case '/api/authenticate/email-link':
        if (!body?.email || body.continueUrl !== emailLinkUrl) return { status: 400, body: { error: 'Missing email' } };
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) return { status: 400, body: { error: 'Failed to send sign-in link' } };
        user.email = body.email;
        return { status: 200 };
      case '/firebase/v1/accounts:signInWithEmailLink':
        if (key !== apiKey) return { status: 400, body: { error: { message: 'API key not valid. Please pass a valid API key.' } } };
        if (body?.oobCode !== linkCode) return { status: 400, body: { error: { message: 'INVALID_OOB_CODE' } } };
        if (!user.email || body.email !== user.email) return { status: 400, body: { error: { message: 'INVALID_EMAIL' } } };
        return { status: 200, body: { idToken, refreshToken: 'device-test-refresh-token', expiresIn: '3600' } };
      case '/api/authenticate':
        if (body?.firebaseToken !== idToken) return { status: 401, body: { error: 'Invalid Firebase token' } };
        return { status: 200, body: { user, token: idToken } };
    }
  }

  // The model drafts the note asked for, then says so.
  function queueReply(path: string, body: any) {
    if (path === '/ai/completion') return ai.reply(path, completionReply('A new word'));
    const answered = body?.messages?.at(-1)?.role === 'tool';
    ai.reply(
      path,
      answered
        ? streamReply({ content: reply.split(/(?<= )/) })
        : streamReply({ toolCalls: [{ id: 'call_1', name: 'draft_note', arguments: JSON.stringify({ ...draft, subject: 'English vocabulary', deckSubject: null, deckFits: false }) }] }),
    );
  }

  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, `http://127.0.0.1:${port}`).pathname;
    const send = ({ status, body }: Answer) => {
      console.log(`${request.method} ${path} ${status}`);
      if (status >= 400) refused.push(`${request.method} ${path} ${status}`);
      if (response.headersSent) return response.destroy();
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      await respond(request, response, send);
    } catch (error) {
      send({ status: 500, body: { error: String(error) } });
    }
  });

  async function respond(request: IncomingMessage, response: ServerResponse, send: (answer: Answer) => void) {
    const url = new URL(request.url!, `http://127.0.0.1:${port}`);
    const token = String(request.headers['x-user-auth'] ?? '');
    if (request.method !== 'POST') return send({ status: 404 });
    const text = await bodyOf(request);
    const body = JSON.parse(text);

    const signIn = answer(url.pathname, url.searchParams.get('key'), body);
    if (signIn) return send(signIn);
    if (token !== idToken) return send({ status: 401, body: { error: 'Missing authentication token.' } });
    if (url.pathname === '/api/sync/pull') return send(content.pull(body));
    if (url.pathname === '/api/sync/push') return send(content.push(body));
    if (!url.pathname.startsWith('/api/ai/')) return send({ status: 404 });

    queueReply(url.pathname.slice('/api'.length), body);
    const streamed = await ai.fetch(url.pathname, { method: 'POST', headers: { 'X-USER-AUTH': token }, body: text });
    if (!streamed.ok) return send({ status: streamed.status, body: { error: await streamed.text() } });
    console.log(`POST ${url.pathname} ${streamed.status}`);
    response.writeHead(streamed.status, { 'Content-Type': streamed.headers.get('Content-Type') ?? 'text/plain' });
    for await (const chunk of streamed.body!) response.write(chunk);
    response.end();
  }

  return {
    /** The requests turned away, which the real services would turn away too. */
    refused,
    /** The titles of the notes the app has saved and sent. */
    notes: () =>
      [...new Set(content.pushes.flat().map((row) => row.newDocumentState?.id))]
        .map((id) => id && content.get(id))
        .flatMap((doc) => (doc && doc.contentType === 'note' && !doc._deleted ? [String(doc.title)] : [])),
    start: () => new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve)),
    stop: () => server.close(),
  };
}
