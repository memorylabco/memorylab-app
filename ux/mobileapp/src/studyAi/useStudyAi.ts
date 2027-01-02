import type { Draft, DraftMark, InterruptPayload, Message, OperationDecision, RunCallbacks } from '@memorylab/agent';
import type { UndoState } from '@memorylab/agent/changeParts';
import type { AppliedChange } from '@memorylab/agent/changes';
import { explanationName } from '@memorylab/agent/explain';
import { askedScope, onQuizSaved, type QuizScope } from '@memorylab/agent/quiz';
import type { OpenDocument } from '@memorylab/agent/screenContext';
import { followRun, starting, type Working } from '@memorylab/agent/steps';
import type { ContentDocument, NewNoteFiling } from '@memorylab/core';
import { getDocument, type NoteFields } from '@memorylab/storage';
import { randomUUID } from 'expo-crypto';
import { useEffect, useReducer, useRef, useState } from 'react';

import { useAiFetch } from '@/ai/useAi';
import { useAuth } from '@/auth/AuthProvider';
import { noteFields } from '@/capture/draft';
import { covered } from '@/quiz/covered';
import { appDatabase } from '@/storage/appDatabase';
import { noteDraftOf, withMarks } from './draftNotes';
import { readOpenDocument } from './openDocument';
import { formsSettled } from './onScreen';
import { followEnd, runEnd } from './runs';
import type { StudyAiSession } from './session';

/** A message on its way, or an answer to a question when it is null, and how far its reply has got. */
export type Sending = { message: string | null; working: Working; canStop: boolean };

/** What a stopped answer had written, which its thread doesn't hold, and how many messages it comes after. */
export type Kept = { after: number; text: string };

/** What Study AI stopped for: a question, or changes to approve. */
export type Stop = Extract<InterruptPayload, { type: 'clarification' | 'operation-review' }>;
export type Asked = Extract<Stop, { type: 'clarification' }>;

export type Review = Extract<Stop, { type: 'operation-review' }>;

/** Tells a stop from every other, as two in one turn share an id. */
export const stopKey = (stop: Stop) => `${stop.id}/${(stop.type === 'clarification' ? stop.call : stop.index) ?? ''}`;

// A quiz from an older conversation asks its questions this way too, which the phone doesn't show.
const stopIn = (stop: InterruptPayload | undefined): Stop | null => (stop && stop.type !== 'quiz-question' ? stop : null);

// What each turn of changes applied since the app opened replaced, so Undo works until it closes.
const batches = new Map<string, { userId: string; changes: AppliedChange[]; undo: UndoState }>();

/** Counts Autopilot's filing of a note as part of making it, so Undo takes only the user's own changes for theirs. */
export function noteFiled(noteId: string, { deckId, tags }: NewNoteFiling['apply']) {
  const filed = (made: ContentDocument): ContentDocument => ({
    ...made,
    ...(deckId === undefined ? {} : { topicId: deckId }),
    tags: [...(made.tags ?? []), ...tags],
  });
  for (const applied of batches.values()) {
    applied.changes = applied.changes.map((change) => (change.id === noteId && change.before === null ? { ...change, after: filed(change.after) } : change));
  }
}

// The batch each answer was saved as a note in since the app opened, by the answer's thread, place and text.
const notesSaved = new Map<string, string>();

/** A thread's messages, and what it waits on. What was written for any stop but that is forgotten. */
async function readThread({ agent, forgetOldAnswers }: StudyAiSession, id: string) {
  const [messages, stop] = await Promise.all([
    agent.threadHistory(id),
    agent.pendingQuestion(id).then(
      (waiting) => {
        const stop = stopIn(waiting);
        forgetOldAnswers(id, stop ? stopKey(stop) : undefined);
        return stop;
      },
      () => null,
    ),
  ]);
  return { messages, stop };
}

/** Whether a thread ends with this answer to a question, so that sending it again is to go on from it. */
function endsWithAnswer(messages: Message[], answer: string) {
  const last = messages.at(-1);
  return last?.role === 'clarification-result' && last.answer === answer;
}

/** Takes a message left without an answer back out of its thread, and deletes one left with nothing. Says whether it did. */
async function takeBack({ agent, dropThread }: StudyAiSession, id: string, message: string) {
  try {
    if (!(await agent.takeBack(id, message))) return false;
    await dropThread(id);
    return true;
  } catch (error) {
    console.error('The message couldn’t be taken back.', error);
    return false;
  }
}

/**
 * Study AI's conversation on the screen: one thread, started by the first message, or `goOnIn` if the user still has
 * that one. Each message is sent with the document it is `over`, if any, as that is then. `openQuiz` opens a quiz the
 * model starts, whose result goes in the thread given. `writeAgain` puts a message left without an answer back in its
 * field, and says whether it could; `left` is what the field holds as Study AI opens. A message back in the field is
 * taken out of its thread.
 */
export function useStudyAi({
  goOnIn,
  left,
  over,
  openQuiz,
  writeAgain,
}: {
  goOnIn: string | null | undefined;
  left: string | undefined;
  over: OpenDocument | null;
  openQuiz: (scope: QuizScope, threadId: string) => void;
  writeAgain: (message: string) => boolean;
}) {
  const auth = useAuth();
  const aiFetch = useAiFetch();
  const userId = auth.user?.id ?? null;
  const send = useRef(aiFetch);
  const [session, setSession] = useState<StudyAiSession | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<Message[]>([]);
  const [opened, setOpened] = useState(!goOnIn);
  const [sending, setSending] = useState<Sending | null>(null);
  const [kept, setKept] = useState<Kept[]>([]);
  const stopped = useRef(false);
  const [stop, setStop] = useState<Stop | null>(null);
  const [, batchesChanged] = useReducer((count: number) => count + 1, 0);
  const [failed, setFailed] = useState(false);
  // A draft being saved, removed or put back.
  const [marking, setMarking] = useState(false);
  // The draft that couldn't be saved or changed, and what to say.
  const [draftFailed, setDraftFailed] = useState<{ id: string; text: string } | null>(null);
  // The thread on screen, for a run that made it to read.
  const current = useRef<string | null>(null);
  const goTo = (id: string | null) => {
    current.current = id;
    setThreadId(id);
  };
  const open = useRef(true);
  // One message at a time: the agent shares its callbacks and its abort between runs.
  const inFlight = useRef(false);
  // Moves on with each thread opened or message sent, so an older read of a thread's history isn't shown.
  const shown = useRef(0);
  // Settles once the run in flight has ended.
  const runEnded = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    send.current = aiFetch;
  });

  useEffect(() => {
    if (!userId) return;
    // LangChain loads only once Study AI opens.
    const { startStudyAi } = require('./session') as typeof import('./session');
    const started = startStudyAi(userId, (path, init) => send.current(path, init));
    open.current = true;
    setSession(started);
    const goOn = async (id: string) => {
      await runEnd(id);
      if (!getDocument(appDatabase(), userId, id) || (left && (await takeBack(started, id, left)))) return;
      const { messages, stop } = await readThread(started, id);
      if (!open.current || !messages.length) return;
      goTo(id);
      setHistory(messages);
      setStop(stop);
    };
    if (goOnIn) void goOn(goOnIn).finally(() => setOpened(true));
    else setOpened(true);
    return () => {
      open.current = false;
      started.agent.abort();
    };
  }, [userId]);

  // A quiz saved in the thread shown; a run in flight reads the thread itself as it ends.
  useEffect(
    () =>
      onQuizSaved((id) => {
        if (id !== threadId || !session || inFlight.current) return;
        const showing = shown.current;
        session.agent.threadHistory(id).then(
          (messages) => {
            if (open.current && showing === shown.current && messages.length) setHistory(messages);
          },
          () => {},
        );
      }),
    [session, threadId],
  );

  /** Sends a message, with the document it is `about`, unless one is on its way, and says whether it was taken. */
  function sendMessage(text: string, about = over) {
    const message = text.trim();
    if (!message || !session || !opened || inFlight.current) return false;
    if (threadId && !stop && endsWithAnswer(history, message)) {
      start(null, message, async (callbacks) => {
        const { agent } = session;
        const now = await agent.threadHistory(threadId);
        // Another device has gone on with it, which shows once this ends.
        if (now.length !== history.length || !endsWithAnswer(now, message)) return;
        const left = await agent.unanswered(threadId);
        if (left?.canRetry) await agent.retry(threadId, { ...callbacks, at: left.at });
        else await agent.sendMessage(message, threadId, callbacks);
      });
      return true;
    }
    start(message, message, async (callbacks) => {
      const context = about && (await readOpenDocument(userId!, about).catch(() => null));
      // Closed while the note settled: the message is in the field when Study AI opens there again.
      if (!open.current) return;
      let id = threadId;
      if (!id) {
        const name = explanationName(message);
        id = await session.agent.createThread(name ?? 'New thread');
        if (!open.current) {
          // Closed while it was being made, so nothing will ever be said in it.
          await session.dropThread(id);
          return;
        }
        goTo(id);
        followEnd(id, runEnded.current);
        if (!name) session.nameThread(id, message).catch(() => {});
      }
      await session.agent.sendMessage(message, id, { ...callbacks, attachments: context?.attachments, canTakeBack: true });
    });
    return true;
  }

  /** Opens the quiz the model asks for in a thread and returns it, or null when there is nothing to quiz on. */
  async function startQuiz(request: Parameters<typeof askedScope>[0], threadId: string) {
    const asked = askedScope(request, over);
    const material = asked && (await covered(userId!, asked));
    if (!material || !open.current || stopped.current) return null;
    // Each read of a big deck draws other notes, and the quiz is opened again on these.
    const scope = asked.kind === 'deck' ? { ...asked, noteIds: material.items.map(({ id }) => id) } : asked;
    openQuiz(scope, threadId);
    return { title: material.title, scope };
  }

  /** Answers the question Study AI waits on, unless a message is on its way, and says whether the answer was taken. */
  function answer(text: string) {
    const given = text.trim();
    if (!given || stop?.type !== 'clarification') return false;
    return resume(stop, stop.value.map(() => given), given);
  }

  /** Applies or cancels the changes Study AI waits on, unless a message is on its way. */
  function decide(decision: OperationDecision) {
    if (stop?.type === 'operation-review') resume(stop, decision, '');
  }

  function resume(waiting: Stop, value: unknown, text: string) {
    if (!session || !threadId || inFlight.current) return false;
    start(null, text, async (callbacks) => {
      await formsSettled();
      if (!open.current) return;
      await session.agent.resume(threadId, value, { ...callbacks, question: waiting });
    });
    return true;
  }

  const undoState = (batch: string | undefined) => {
    const applied = batch ? batches.get(batch) : undefined;
    return applied?.userId === userId ? applied.undo : undefined;
  };

  async function undo(batch: string) {
    const applied = batches.get(batch);
    if (!session || !applied || applied.userId !== userId || applied.undo.status === 'undoing' || applied.undo.status === 'undone') return;
    applied.undo = { status: 'undoing' };
    batchesChanged();
    await formsSettled();
    try {
      applied.undo = { status: 'undone', ...session.undoChanges(applied.changes) };
    } catch {
      applied.undo = { status: 'failed' };
    }
    batchesChanged();
  }

  const answerKey = (at: number) => JSON.stringify([userId, threadId, at, history[at]?.content]);

  /** Saves a note made from the answer at a place in the thread, as a batch of its own. Its form is kept in `place`. */
  function saveAnswer(at: number, noteId: string, fields: NoteFields, place: string) {
    if (!session || !userId) throw new Error('Study AI isn’t open');
    const batch = randomUUID();
    batches.set(batch, { userId, changes: session.saveNote(noteId, fields, place), undo: { status: 'ready' } });
    notesSaved.set(answerKey(at), batch);
    batchesChanged();
  }

  /** The batch an answer was saved as a note in, if it was. */
  const answerSaved = (at: number) => notesSaved.get(answerKey(at));

  /** Shows `message` on its way as `run` sends it, then the thread as that left it. `text` is written again if it fails. */
  function start(message: string | null, text: string, run: (callbacks: RunCallbacks) => Promise<void>) {
    inFlight.current = true;
    shown.current++;
    setFailed(false);
    setStop(null);
    stopped.current = false;
    // Stopped any sooner, the message wouldn't be in its thread, or changes just approved might not be made.
    let canStop = false;
    setSending({ message, working: starting, canStop });
    const { onToken, onStatus: follow, onToolEnd, now } = followRun((working) => setSending({ message, working, canStop }));
    const onStatus = (status: string) => {
      canStop ||= status === 'Thinking...';
      follow(status);
    };
    const onApplied: RunCallbacks['onApplied'] = ({ id, changes }) => {
      if (userId) batches.set(id, { userId, changes, undo: { status: 'ready' } });
    };
    // The run made or found its thread before the model could ask for a quiz.
    let quizOpened = false;
    const onQuiz: RunCallbacks['onQuiz'] = async (request) => {
      const started = await startQuiz(request, current.current!);
      quizOpened ||= started !== null;
      return started;
    };
    runEnded.current = (async () => {
      let ok = true;
      try {
        await run({ onToken, onStatus, onToolEnd, onApplied, onQuiz });
      } catch (error) {
        console.error('Study AI couldn’t answer.', error);
        // The quiz is what was asked for, without the words about it.
        ok = quizOpened;
      }
      // Closing Study AI cuts a run short without an error.
      const cut = stopped.current;
      if (message !== null && !quizOpened && (!ok || !open.current) && writeAgain(message)) {
        const sentIn = current.current;
        if (sentIn && session && (await takeBack(session, sentIn, message)) && open.current) {
          goTo(null);
          setHistory([]);
          setKept([]);
        }
      }
      const id = current.current;
      const thread = id && session ? await readThread(session, id).catch(() => null) : null;
      inFlight.current = false;
      if (!open.current) return;
      // The thread holds at least the message sent, unless it couldn't be read.
      if (thread?.messages.length) setHistory(thread.messages);
      const { text: written } = now();
      // Stop can be pressed just as the thread takes the whole answer.
      if (cut && thread && written.trim() && thread.messages.at(-1)?.role !== 'assistant') {
        setKept((before) => [...before, { after: thread.messages.length, text: written }]);
      }
      setStop(thread?.stop ?? null);
      if (!ok) {
        setFailed(true);
        // An answer to a question that still waits is still in its own field.
        if (text && message === null && thread?.stop?.type !== 'clarification') writeAgain(text);
      }
      setSending(null);
    })();
    if (threadId) followEnd(threadId, runEnded.current);
  }

  /** Stops the answer being written, keeping what it has so far on screen. */
  function stopAnswer() {
    if (!sending?.canStop) return;
    stopped.current = true;
    session?.agent.abort();
  }

  /**
   * Shows an earlier thread, which the next message continues, and says whether it did: not while a message is on its
   * way, nor once another thread is chosen or a message sent before it is read.
   */
  async function openThread(id: string) {
    if (!session || inFlight.current) return false;
    const opening = ++shown.current;
    const { messages, stop } = await readThread(session, id);
    if (!open.current || opening !== shown.current) return false;
    goTo(id);
    setHistory(messages);
    setKept([]);
    setStop(stop);
    setFailed(false);
    return true;
  }

  /**
   * Changes each draft in turn, stopping at one that can't be changed, unless a message or another change is on its
   * way. Says whether every draft was changed.
   */
  async function changeDrafts(
    list: Draft[],
    couldnt: string,
    change: (session: StudyAiSession, threadId: string, draft: Draft) => Promise<DraftMark>,
  ) {
    if (!session || !threadId || inFlight.current) return false;
    inFlight.current = true;
    const showing = shown.current;
    setMarking(true);
    setDraftFailed(null);
    let failedAt: Draft | null = null;
    const marks = new Map<string, DraftMark>();
    for (const draft of list) {
      try {
        marks.set(draft.id, await change(session, threadId, draft));
      } catch {
        failedAt = draft;
        break;
      }
    }
    const messages = await session.agent.threadHistory(threadId).catch(() => null);
    inFlight.current = false;
    if (!open.current) return !failedAt;
    // The thread holds the marks even when it can't be read back, so the screen shows them as made.
    if (showing === shown.current) setHistory((current) => (messages?.length ? messages : withMarks(current, marks)));
    if (failedAt) setDraftFailed({ id: failedAt.id, text: couldnt });
    setMarking(false);
    return !failedAt;
  }

  const couldntSave = 'Memory Lab couldn’t save this draft. Try again.';
  const couldntChange = 'Memory Lab couldn’t change this draft. Try again.';

  const drafts = {
    save: (list: Draft[]) =>
      changeDrafts(list, couldntSave, (session, threadId, draft) => session.saveDraft(threadId, draft, noteFields(noteDraftOf(draft)))),
    /** Saves a draft as edited in the note form. */
    saveEdited: (draft: Draft, fields: NoteFields) =>
      changeDrafts([draft], couldntSave, (session, threadId) => session.saveDraft(threadId, draft, fields)),
    remove: (draft: Draft) => changeDrafts([draft], couldntChange, (session, threadId) => session.removeDraft(threadId, draft)),
    undo: (draft: Draft) => changeDrafts([draft], couldntChange, (session, threadId) => session.undoDraft(threadId, draft)),
  };

  return {
    ready: session !== null && opened,
    threadId,
    history,
    sending,
    kept,
    stop,
    failed,
    send: sendMessage,
    stopAnswer,
    answer,
    decide,
    saveAnswer,
    answerSaved,
    undoState,
    undo,
    openThread,
    /** A message or a change to a draft is on its way. */
    busy: sending !== null || marking,
    draftFailed,
    drafts,
  };
}

export type StudyAi = ReturnType<typeof useStudyAi>;
