import type { InterruptPayload, Message } from '@memorylab/agent';
import type { AppliedChange } from '@memorylab/agent/changes';
import type { NoteFields } from '@memorylab/storage';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { contentApiUrl } from '../auth/config';
import type { Place } from '../frame/place';
import { useQuiz } from '../quiz/QuizProvider';
import { locks } from '../notes/drafts';
import { onQuizSaved } from '../quiz/record';
import type { QuizScope } from '../quiz/types';
import { useStorage } from '../storage/StorageProvider';
import { useUnsavedText } from '../update/typedText';
import { readScreenContext } from './screenContext';
import type { Session } from './session';

export type Level = 'Simpler' | 'Standard' | 'Deeper';

/** `sourceId` is the note or page the quote was selected in. */
export type Explaining = { quote: string; source: string; sourceId?: string; level: Level };

/** The run in flight: what it has written of its answer, and before it, between its tools, and the steps it has taken. */
export type Working = { before: string; text: string; steps: string[]; current: string };

// Text the thread keeps no copy of, such as a stopped answer or a quiz answer's feedback, shown after the message it follows.
// `partial` is an answer a lost connection cut off, which asking again replaces.
type Kept = { after: number; text: string; partial?: boolean };

type Callbacks = NonNullable<Parameters<Session['agent']['resume']>[2]>;

const DONE: Record<string, string> = {
  'Searching notes...': 'Searched your notes',
  'Fetching topics...': 'Read your topics',
  'Fetching decks...': 'Read your decks',
  'Fetching pages...': 'Read your pages',
  'Fetching notes...': 'Read your notes',
  'Fetching note...': 'Read a note',
  'Fetching tags...': 'Read your tags',
  'Finding related notes...': 'Found related notes',
};

const present = (status: string) => status.replace(/\.\.\.$/, '');

const AGAIN: Record<Level, string> = {
  Simpler: 'Explain it again more simply, for someone new to it.',
  Standard: 'Explain it again at a standard level.',
  Deeper: 'Explain it again in more depth.',
};

const shortQuote = (quote: string) => {
  const words = quote.trim().split(/\s+/);
  return words.length > 4 ? `${words.slice(0, 4).join(' ')}…` : words.join(' ');
};

/**
 * A question left without an answer. `text` is the question when the thread doesn't hold it, `again` asks it again, and
 * `saving` says the run ended as it saved approved changes, which asking again could make twice.
 */
export type Unanswered = { text?: string; again?: () => void; saving?: boolean };

// Held while a thread's run is under way, so another tab doesn't take its question as left without an answer.
const runLock = (threadId: string) => `memorylab-study-ai-run/${threadId}`;

const whileRunning = <T>(threadId: string, signal: AbortSignal, run: () => Promise<T>): Promise<T> =>
  locks ? (locks.request(runLock(threadId), { mode: 'shared', signal }, run) as Promise<T>) : run();

/** Waits for any run of the thread, in another tab too, to end, and keeps others waiting until `run` has. */
const afterOtherRuns = <T>(threadId: string, signal: AbortSignal, run: () => Promise<T>): Promise<T> =>
  locks ? (locks.request(runLock(threadId), { signal }, run) as Promise<T>) : run();

const isRunning = async (threadId: string) => !!(await locks?.query())?.held?.some((lock) => lock.name === runLock(threadId));

const questionsIn = (messages: Message[]) => messages.filter((message) => message.role === 'user').length;

const starting: Working = { before: '', text: '', steps: [], current: 'Thinking' };

/** What a quiz asked for in chat covers when the model names no notes and no page: the screen beside the panel. */
function screenScope(place: Place, total: number): QuizScope | null {
  if (place.screen === 'note') return { kind: 'note', noteId: place.noteId, total };
  if (place.screen === 'deck') return { kind: 'deck', deckId: place.deckId, total };
  if (place.screen === 'page') return { kind: 'page', pageId: place.pageId, total };
  return null;
}

/** The note or page a selection on `place` was made in. */
export const selectedIn = (place: Place): { sourceId?: string } =>
  place.screen === 'note' ? { sourceId: place.noteId } : place.screen === 'page' ? { sourceId: place.pageId } : {};

export type UndoState = { status: 'ready' } | { status: 'undoing' } | { status: 'undone'; kept: number } | { status: 'failed' };

// What each batch applied in this page replaced, so Undo works until the page closes, whether or not the panel stays open.
const batches = new Map<string, { userId: string; changes: AppliedChange[]; undo: UndoState }>();

/**
 * Study AI's conversation in the panel: the agent loads when the panel first opens. A new `thread` object opens that
 * thread, and a new `question` object asks it in a new thread.
 */
export function useStudyAi({
  place,
  online,
  thread,
  question: newQuestion,
}: {
  place: Place;
  online: boolean;
  thread?: { id: string } | null;
  question?: { text: string } | null;
}) {
  const storage = useStorage();
  const quiz = useQuiz();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [session, setSession] = useState<Session | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<Message[]>([]);
  const [kept, setKept] = useState<Kept[]>([]);
  const [sentText, setSentText] = useState<string | null>(null);
  const [working, setWorking] = useState<Working | null>(null);
  const [running, setRunning] = useState(false);
  const [question, setQuestion] = useState<InterruptPayload | null>(null);
  const [unanswered, setUnanswered] = useState<Unanswered | null>(null);
  const [explaining, setExplaining] = useState<Explaining | null>(null);
  const stopping = useRef(false);
  // The run that a lost connection stopped, as its place in `generation`.
  const cutOff = useRef<number | null>(null);
  // Aborted with the run, which can still be waiting for another tab's.
  const turn = useRef(new AbortController());
  // The question of the run in flight, and how many the thread on screen held before it.
  const asking = useRef<{ text: string | null; after: number }>({ text: null, after: 0 });
  const shown = useRef<string | null>(null);
  // One run at a time: the agent shares its callbacks and its abort between runs.
  const inFlight = useRef(false);
  // Moves on when the user stops, switches thread or closes the panel, so a run still being prepared doesn't start.
  const generation = useRef(0);
  const agent = useRef<Session['agent'] | null>(null);
  // Settles once the run in flight has ended and saved its thread.
  const runEnded = useRef<Promise<void>>(Promise.resolve());
  const [, batchesChanged] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!user) return;
    let stopped = false;
    import('./session').then(
      ({ startSession }) => {
        if (!stopped) setSession(startSession({ storage, userId: user.id, baseUrl: contentApiUrl, idToken: user.idToken }));
      },
      () => {
        if (stopped) return;
        setLoadFailed(true);
        setWorking(null);
      },
    );
    return () => {
      stopped = true;
    };
  }, [storage, user]);

  useEffect(() => {
    agent.current = session?.agent ?? null;
    // A thread chosen while the agent was loading opens now.
    if (session && shown.current) void show(shown.current);
  }, [session]);

  useEffect(
    () => () => {
      generation.current++;
      agent.current?.abort();
      turn.current.abort();
    },
    [],
  );

  useEffect(() => {
    if (thread) void openThread(thread.id);
  }, [thread]);

  // A question waits for the agent to load and the run it stopped to end; whatever moves the panel on meanwhile drops it.
  const waiting = useRef<{ text: string; ticket: number; thread: string | null; screen: ReturnType<typeof attachments> } | null>(null);

  function askWaiting() {
    const question = waiting.current;
    if (!question || !session) return;
    waiting.current = null;
    void runEnded.current.then(() => {
      if (generation.current !== question.ticket) return;
      const ask = () => latest.current.sendIn(question.thread, question.text, question.screen);
      if (ask()) return;
      // The connection dropped while it waited.
      setSentText(null);
      setWorking(null);
      setUnanswered({ text: question.text, again: ask });
    });
  }

  useEffect(() => {
    if (!newQuestion) return;
    leave(null);
    waiting.current = { text: newQuestion.text, ticket: generation.current, thread: null, screen: attachments() };
    setSentText(newQuestion.text);
    setWorking(starting);
    askWaiting();
  }, [newQuestion]);

  useEffect(askWaiting, [session]);

  // A quiz saved in the thread on screen shows once no run is changing it.
  useEffect(
    () =>
      onQuizSaved((id) => {
        if (shown.current === id && !inFlight.current) void show(id);
      }),
    [],
  );

  const busy = running;
  // A reload would cut an answer short, or lose a question its thread doesn't hold, as one waiting for the agent.
  useUnsavedText(busy || sentText !== null || unanswered?.text !== undefined);

  const stop = useCallback(() => {
    stopping.current = true;
    generation.current++;
    agent.current?.abort();
    turn.current.abort();
  }, []);

  useEffect(() => {
    if (online || !busy) return;
    stop();
    cutOff.current = generation.current;
  }, [online, busy, stop]);

  async function show(id: string) {
    if (!agent.current) return;
    const [messages, asked] = await Promise.all([
      agent.current.threadHistory(id),
      agent.current.pendingQuestion(id).catch(() => undefined),
    ]);
    if (shown.current !== id) return;
    setHistory(messages);
    setQuestion(asked ?? null);
    // The run just left, or another tab's, can still be under way.
    await runEnded.current;
    if (await isRunning(id).catch(() => false)) return;
    const left = await leftUnanswered(id);
    // A question that never reached the thread stays, as only the screen has it.
    if (shown.current === id && !inFlight.current) setUnanswered((before) => (before?.text !== undefined ? before : left));
  }

  async function leftUnanswered(id: string): Promise<Unanswered | null> {
    const left = await agent.current?.unanswered(id).catch(() => undefined);
    return left ? (left.canRetry ? { again: () => latest.current.retry(id, left.at) } : { saving: true }) : null;
  }

  /**
   * What to show of a run that failed or was cut off, or null when its question was answered all the same. A question
   * the thread doesn't hold stays on screen, and `resend` asks it again.
   */
  async function failure(resend?: () => void): Promise<Unanswered | null> {
    const id = shown.current;
    const { text, after } = asking.current;
    const messages = id && agent.current ? await agent.current.threadHistory(id) : [];
    // Another tab can have added a question of its own.
    const held = questionsIn(messages) > after && messages.findLast((message) => message.role === 'user')?.content === text;
    if (text !== null && !held) return { text, again: resend };
    if (!id) return { again: resend };
    const left = await leftUnanswered(id);
    if (left) return left;
    const waiting = await agent.current?.pendingQuestion(id).catch(() => undefined);
    if (waiting) setQuestion(waiting);
    return null;
  }

  function retry(id: string, at: string) {
    exclusive(null, async (current) => {
      setKept((before) => before.filter((entry) => !entry.partial));
      let went = false;
      await afterOtherRuns(id, turn.current.signal, () =>
        run(id, current, (callbacks) => {
          const onStatus = (status: string) => {
            went = true;
            callbacks.onStatus?.(status);
          };
          return session!.agent.retry(id, { ...callbacks, onStatus, at });
        }),
      );
      // Another tab went on with it meanwhile, and it may now wait for the user or for another try.
      if (!went && current()) void show(id);
    });
  }

  /**
   * Starts `work` unless another run is in flight, showing the run as working from the start, and says whether it
   * started. A cancelled run stays in flight until it has finished cleaning up. `resend` starts it over if it fails
   * before its thread holds the question.
   */
  function exclusive(sent: string | null, work: (current: () => boolean) => Promise<void>, resend?: () => void): boolean {
    if (inFlight.current || !session || !online) return false;
    inFlight.current = true;
    let ended!: () => void;
    runEnded.current = new Promise<void>((resolve) => (ended = resolve));
    setRunning(true);
    const ticket = ++generation.current;
    stopping.current = false;
    cutOff.current = null;
    turn.current = new AbortController();
    asking.current = { text: sent, after: questionsIn(latest.current.history) };
    setUnanswered(null);
    setSentText(sent);
    setWorking(starting);
    void (async () => {
      try {
        await work(() => generation.current === ticket);
      } catch {
        if (!stopping.current) {
          const left = await failure(resend);
          if (generation.current === ticket) setUnanswered(left ?? {});
        }
      } finally {
        if (cutOff.current !== null) {
          const left = await failure(resend);
          if (generation.current === cutOff.current) setUnanswered(left);
        }
        inFlight.current = false;
        ended();
        setRunning(false);
        setSentText(null);
        setWorking(null);
      }
    })();
    return true;
  }

  async function run(id: string, current: () => boolean, go: (callbacks: Callbacks) => Promise<string>) {
    if (!current()) return;
    // A question waiting for its answer stays on screen until another run starts.
    setQuestion(null);
    // Text written before the agent's last turn, such as a quiz answer's feedback, which the thread doesn't keep.
    let earlier = '';
    let text = '';
    let asked = false;
    const steps: string[] = [];
    let step = 'Thinking';
    let tool = '';
    const update = () => setWorking({ before: earlier, text, steps: [...steps], current: step });
    try {
      await go({
        onToken: (token) => {
          text += token;
          step = 'Writing the answer';
          update();
        },
        onStatus: (status) => {
          if (status === 'Thinking...') {
            earlier += text;
            text = '';
            step = 'Thinking';
          } else {
            tool = status;
            step = present(status);
          }
          update();
        },
        onToolEnd: (_name, ok) => {
          const done = DONE[tool];
          if (ok && done && steps.at(-1) !== done) steps.push(done);
          step = 'Thinking';
          update();
        },
        onInterrupt: (payload) => {
          asked = true;
          setQuestion(payload);
        },
        onApplied: (batch) => {
          batches.set(batch.id, { userId, changes: batch.changes, undo: { status: 'ready' } });
        },
        onQuiz: async ({ topic, notes, pageId, total }) => {
          const scope: QuizScope | null = notes?.length
            ? {
                kind: 'notes',
                topic,
                notes: notes.map((note) => ({ ...(note.id ? { id: note.id } : {}), title: note.title })),
                total,
              }
            : pageId
              ? { kind: 'page', pageId, total }
              : screenScope(place, total);
          return scope && quiz ? quiz.start(scope, { threadId: id, after: runEnded.current, quiet: true }) : null;
        },
      });
    } finally {
      // A Stop pressed after the run ended, while its history is read, stopped nothing.
      const stopped = stopping.current;
      if (shown.current === id) {
        const messages = await session!.agent.threadHistory(id);
        if (shown.current === id) {
          const unsaved = stopped || asked;
          const partial = stopped && cutOff.current !== null;
          const keep = earlier + (unsaved && !partial ? text : '');
          // The agent's closing answer is saved, so what it wrote before that goes ahead of it.
          const after = unsaved || !text ? messages.length : messages.length - 1;
          if (keep.trim()) setKept((before) => [...before, { after, text: keep }]);
          if (partial && text.trim()) setKept((before) => [...before, { after, text, partial }]);
          setHistory(messages);
        }
      }
    }
  }

  async function startThread(name: string, current: () => boolean) {
    if (!current()) return null;
    const id = await session!.agent.createThread(name);
    if (!current()) {
      // The user moved on while it was being made, so nothing will ever be said in it.
      await storage.write('deleteDocument', userId, id);
      return null;
    }
    shown.current = id;
    setThreadId(id);
    return id;
  }

  async function attachments() {
    const context = await readScreenContext(storage, userId, place).catch(() => null);
    return { context, attachments: context?.attachments ?? [] };
  }

  /** Sends `message` in the open thread, once the agent has loaded, and says whether it was taken. */
  function send(message: string) {
    if (session) return sendIn(threadId, message);
    const text = message.trim();
    if (!text || !online || loadFailed || waiting.current) return false;
    waiting.current = { text, ticket: generation.current, thread: threadId, screen: attachments() };
    setSentText(text);
    setWorking(starting);
    return true;
  }

  /**
   * Sends `message` in thread `inThread`, or in a new thread when it's null, with what the screen shows now, or
   * `screen`, read when it was asked.
   */
  function sendIn(inThread: string | null, message: string, screen?: ReturnType<typeof attachments>) {
    const text = message.trim();
    if (!text) return false;
    return exclusive(text, async (current) => {
      // The screen is read before any new thread is made, so a run cancelled meanwhile leaves none behind.
      const { attachments: sent } = await (screen ??= attachments());
      let id = inThread;
      if (!id) {
        id = await startThread('New thread', current);
        if (!id) return;
        const named = id;
        session!.title(text).then(
          (name) => storage.write('updateDocument', userId, named, { name }),
          () => {},
        );
      }
      const thread = id;
      await run(thread, current, (callbacks) => whileRunning(thread, turn.current.signal, () => session!.agent.sendMessage(text, thread, { ...callbacks, attachments: sent })));
    }, () => latest.current.sendIn(shown.current, text, screen));
  }

  function explain(quote: string) {
    return exclusive(null, async (current) => {
      const { context, attachments: sent } = await attachments();
      if (!current()) return;
      const source = context?.title ?? 'this screen';
      const message = `Explain this passage from “${source}”:\n\n“${quote}”`;
      setSentText(message);
      asking.current = { text: message, after: 0 };
      const id = await startThread(`Explain: ${shortQuote(quote)}`, current);
      if (!id) return;
      setExplaining({ quote, source, ...selectedIn(place), level: 'Standard' });
      setHistory([]);
      setKept([]);
      await run(id, current, (callbacks) => whileRunning(id, turn.current.signal, () => session!.agent.sendMessage(message, id, { ...callbacks, attachments: sent })));
    }, () => latest.current.explain(quote));
  }

  function changeLevel(level: Level) {
    const id = threadId;
    if (!explaining || !id) return false;
    return exclusive(AGAIN[level], async (current) => {
      setExplaining({ ...explaining, level });
      await run(id, current, (callbacks) => whileRunning(id, turn.current.signal, () => session!.agent.sendMessage(AGAIN[level], id, callbacks)));
    }, () => latest.current.changeLevel(level));
  }

  function answer(value: unknown) {
    const id = threadId;
    if (!id) return false;
    // Another tab may have answered the question on screen already.
    const asked = question ?? undefined;
    return exclusive(null, (current) => run(id, current, (callbacks) => whileRunning(id, turn.current.signal, () => session!.agent.resume(id, value, { ...callbacks, question: asked }))));
  }

  function undoState(batch: string | undefined): UndoState | undefined {
    const applied = batch ? batches.get(batch) : undefined;
    return applied?.userId === userId ? applied.undo : undefined;
  }

  async function undo(batch: string) {
    const applied = batches.get(batch);
    if (!applied || applied.userId !== userId || applied.undo.status === 'undoing' || applied.undo.status === 'undone') return;
    applied.undo = { status: 'undoing' };
    batchesChanged();
    try {
      const { kept } = await storage.write('undoStudyAiChanges', userId, applied.changes);
      applied.undo = { status: 'undone', kept };
    } catch {
      applied.undo = { status: 'failed' };
    }
    batchesChanged();
  }

  /** Saves a note made from an answer as a batch of its own, which Undo takes back, and returns the batch. */
  async function saveNote(fields: NoteFields): Promise<string> {
    const changes = await storage.write('applyStudyAiChanges', userId, [
      { name: 'createNote', args: [userId, crypto.randomUUID(), fields] },
    ]);
    const batch = crypto.randomUUID();
    batches.set(batch, { userId, changes, undo: { status: 'ready' } });
    batchesChanged();
    return batch;
  }

  // Try again can be pressed long after its question failed, when the connection or the screen has changed.
  const latest = useRef({ history, retry, sendIn, explain, changeLevel });
  latest.current = { history, retry, sendIn, explain, changeLevel };

  function leave(next: string | null) {
    if (busy) stop();
    generation.current++;
    waiting.current = null;
    shown.current = next;
    setThreadId(next);
    setSentText(null);
    setWorking(null);
    setHistory([]);
    setKept([]);
    setQuestion(null);
    setUnanswered(null);
    setExplaining(null);
  }

  function newThread() {
    leave(null);
  }

  async function openThread(id: string) {
    leave(id);
    await show(id);
  }

  return {
    ready: session !== null,
    loadFailed,
    threadId,
    history,
    kept,
    sentText,
    working,
    question,
    unanswered,
    explaining,
    busy,
    send,
    explain,
    changeLevel,
    answer,
    stop,
    newThread,
    openThread,
    undoState,
    undo,
    saveNote,
  };
}

export type StudyAi = ReturnType<typeof useStudyAi>;
