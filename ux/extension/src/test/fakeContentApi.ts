import { vi } from 'vitest';

type Note = Record<string, any> & { id: string };
type Page = { selection: string; before?: string; after?: string; pageTitle?: string; url?: string };
type PageText = { text: string; pageTitle?: string; url?: string };
type Ideas = {
  ideas: { title: string; line: string; flashcard?: Drafted['flashcard']; cloze?: Drafted['cloze'] }[];
  deckId?: string;
  tooLittleText?: boolean;
};
type Drafted = {
  title: string;
  explanation: string;
  flashcard?: { front: string; back: string; hint: string };
  cloze?: { title: string; text: string; answers: string[] };
  deckId?: string;
};

type Rewritten = Pick<Drafted, 'flashcard' | 'cloze'>;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

// The content API's endpoints for the extension's session, answering only the requests the real ones accept.
export function fakeContentApi(baseUrl: string) {
  let issued = 0;
  const webTokens = new Map<string, string>();
  const refreshTokens = new Map<string, string>();
  const accounts = new Map<string, string>();
  const tokensFor = (email: string) => {
    const refreshToken = `refresh-${++issued}`;
    refreshTokens.set(refreshToken, email);
    accounts.set(`token-${issued}`, email);
    return { token: `token-${issued}`, refreshToken, expiresIn: 3600 };
  };
  let held: Promise<void> | undefined;

  const notes = new Map<string, Note>();
  let etags = 0;

  // Each account has its own copy of an id.
  const store = (note: Note) => void notes.set(`${note.userId}/${note.id}`, { ...note, serverEtag: `etag-${++etags}` });

  // As the real one, it answers each conflict with its own copy, and says nothing of what it wrote.
  const push = (rows: { newDocumentState: Note; assumedMasterState?: Note | null }[], email: string) =>
    rows.flatMap(({ newDocumentState, assumedMasterState }) => {
      const held = notes.get(`${email}/${newDocumentState.id}`);
      if (held && held.serverEtag !== assumedMasterState?.serverEtag) return [held];
      store({ ...newDocumentState, userId: email });
      return [];
    });

  // As the real one, it gives what was written since the checkpoint, oldest first, at most 500 at a time.
  const pull = ({ token }: { token: string | null }, batchSize: number, email: string) => {
    const writtenAt = (note: Note) => Number(note.serverEtag.slice('etag-'.length));
    const documents = [...notes.values()]
      .filter((note) => note.userId === email && writtenAt(note) > Number(token ?? 0))
      .sort((a, b) => writtenAt(a) - writtenAt(b))
      .slice(0, Math.min(batchSize, 500));
    const last = documents.at(-1);
    return { documents, checkpoint: { token: last ? String(writtenAt(last)) : (token ?? '0') } };
  };

  const selectionNote = async (page: Page) => {
    const webAddress = page.url === undefined || /^https?:/.test(page.url);
    if (!page.selection?.trim() || page.selection.length > 8000 || !webAddress) return json(400, { error: 'Invalid page' });
    api.selections.push(page);
    if (api.failing) return json(502, { error: 'The AI reply could not be used.' });
    await api.slow(page);
    const { title, explanation, flashcard = null, cloze = null, deckId } = api.drafts(page);
    const source = page.url ? [`Source: [${new URL(page.url).host}](${page.url})`] : [];
    const content = [`> ${page.selection}`, ...(explanation ? [explanation] : []), ...source].join('\n\n');
    const deck = api.decks.find(({ id }) => id === deckId) ?? null;
    return json(200, { title, explanation, content, flashcard, cloze, deck, aiMode: api.aiMode });
  };

  const keyIdeas = (page: PageText) => {
    const webAddress = page.url === undefined || /^https?:/.test(page.url);
    if (!page.text?.trim() || page.text.length > 30_000 || !webAddress) return json(400, { error: 'Invalid page' });
    api.pages.push(page);
    if (api.failing) return json(502, { error: 'The AI reply could not be used.' });
    if (api.refusal) return json(api.refusal.status, { error: 'Refused', code: api.refusal.code });
    const { ideas, deckId, tooLittleText = false } = api.ideas(page);
    const source = page.url ? `\n\nSource: [${new URL(page.url).host}](${page.url})` : '';
    return json(200, {
      ideas: ideas.map(({ title, line, flashcard = null, cloze = null }) => ({ title, line, content: `${line}${source}`, flashcard, cloze })),
      deck: api.decks.find(({ id }) => id === deckId) ?? null,
      tooLittleText,
      aiMode: api.aiMode,
    });
  };

  const rewritten = async (capture: { kind: string; title: string; content: string }) => {
    if (!capture.title || !capture.content) return json(400, { error: 'Capture is required' });
    api.captures.push(capture);
    const { flashcard = null, cloze = null } = await api.rewrites(capture.kind);
    return json(200, { text: JSON.stringify({ flashcard, cloze, deckId: null, tags: [] }) });
  };

  const api = {
    offline: false,
    // Whether requests get no answer, as those of a panel closed since.
    silent: false,
    // Whether the AI's replies can't be used.
    failing: false,
    // How many pushes are saved but never answered.
    lostReplies: 0,
    // The same, counting only pushes that wrote something.
    lostWrites: 0,
    // How many pushes are answered before the connection goes.
    pushesLeft: Infinity,
    aiMode: 'autopilot',
    decks: [] as { id: string; title: string }[],
    drafts: (_: Page): Drafted => ({ title: 'A note', explanation: '' }),
    rewrites: (_kind: string): Rewritten | Promise<Rewritten> => ({}),
    captures: [] as { kind: string; title: string; content: string }[],
    ideas: (_: PageText): Ideas => ({ ideas: [] }),
    pages: [] as PageText[],
    // How the API refuses a page, or someone who said no to AI.
    refusal: undefined as { status: number; code: string } | undefined,
    // What the reply to a selection waits for.
    slow: (_: Page): Promise<void> | undefined => undefined,
    selections: [] as Page[],
    notes: () => [...notes.values()],
    // As another app saved it, at the time the note says.
    savedElsewhere: (note: Note) => store(note),
    // As an app on another device saves it.
    editElsewhere: (id: string, fields: Partial<Note>) => store({ ...[...notes.values()].find((note) => note.id === id)!, ...fields, updatedAt: Date.now() }),
    requests: [] as string[],
    // The ID token the web app holds for an account.
    webTokenFor(email: string) {
      const token = `web-${++issued}`;
      webTokens.set(token, email);
      return token;
    },
    signIn(account: string, email: string | null = account) {
      const { expiresIn, ...tokens } = tokensFor(account);
      return { id: crypto.randomUUID(), userId: `user-${account}`, email, ...tokens, expiresAt: Date.now() + expiresIn * 1000 };
    },
    endSessions: () => refreshTokens.clear(),
    // Until the returned function is called, requests wait.
    hold() {
      let release = () => {};
      held = new Promise((resolve) => (release = resolve));
      return release;
    },
  };

  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    api.requests.push(url);
    await held;
    if (api.silent) return new Promise(() => {});
    if (api.offline) throw new TypeError('Failed to fetch');
    const isJson = new Headers(init.headers).get('Content-Type') === 'application/json';
    const body = init.method === 'POST' && isJson ? JSON.parse(String(init.body)) : {};
    if (url === `${baseUrl}/authenticate/exchange-token`) {
      const email = webTokens.get(body.firebaseToken);
      return email ? json(200, { user: { id: `user-${email}`, email }, ...tokensFor(email) }) : json(401, { error: 'Invalid Firebase token' });
    }
    if (url === `${baseUrl}/authenticate/refresh`) {
      const email = refreshTokens.get(body.refreshToken);
      return email ? json(200, tokensFor(email)) : json(401, { error: 'Invalid or expired refresh token' });
    }
    const account = accounts.get(new Headers(init.headers).get('X-USER-AUTH') ?? '');
    if (url.startsWith(baseUrl) && !account) return json(401, { error: 'Unauthorized' });
    if (url === `${baseUrl}/decks` && (init.method ?? 'GET') === 'GET') return json(200, { decks: api.decks });
    if (url === `${baseUrl}/ai/selection-note`) return selectionNote(body);
    if (url === `${baseUrl}/ai/key-ideas`) return keyIdeas(body);
    if (url === `${baseUrl}/ai/completion` && body.preset === 'capture-suggest') return rewritten(body.capture);
    if (url === `${baseUrl}/sync/pull` && body.checkpoint && body.batchSize > 0) return json(200, pull(body.checkpoint, body.batchSize, account!));
    if (url === `${baseUrl}/sync/push` && Array.isArray(body)) {
      if (api.pushesLeft-- <= 0) throw new TypeError('Failed to fetch');
      const conflicts = push(body, account!);
      if (conflicts.length === 0 && api.lostWrites-- > 0) throw new TypeError('Failed to fetch');
      if (api.lostReplies-- > 0) throw new TypeError('Failed to fetch');
      return json(200, conflicts);
    }
    throw new Error(`The fake content API has no ${url}`);
  });

  return api;
}
