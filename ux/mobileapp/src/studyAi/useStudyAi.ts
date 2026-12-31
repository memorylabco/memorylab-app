import type { Draft, DraftMark, Message } from '@memorylab/agent';
import { askedScope, onQuizSaved, type QuizScope } from '@memorylab/agent/quiz';
import type { OpenDocument } from '@memorylab/agent/screenContext';
import { followRun, starting, type Working } from '@memorylab/agent/steps';
import { getDocument, type NoteFields } from '@memorylab/storage';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/auth/AuthProvider';
import { noteFields } from '@/capture/draft';
import { covered } from '@/quiz/covered';
import { appDatabase } from '@/storage/appDatabase';
import { noteDraftOf, withMarks } from './draftNotes';
import { readOpenDocument } from './openDocument';
import { followEnd } from './runs';
import type { StudyAiSession } from './session';

/** A message on its way, and how far its answer has got. */
export type Sending = { message: string; working: Working };

/**
 * Study AI's conversation on the screen: one thread, started by the first message, or `goOnIn` if the user still has
 * that one. Each message is sent with the document it is `over`, if any, as that is then. `openQuiz` opens a quiz the
 * model starts, whose result goes in the thread given.
 */
export function useStudyAi(
  goOnIn: string | null | undefined,
  over: OpenDocument | null,
  openQuiz: (scope: QuizScope, threadId: string) => void,
) {
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const send = useRef(auth.authorizedFetch);
  const [session, setSession] = useState<StudyAiSession | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<Message[]>([]);
  const [opened, setOpened] = useState(!goOnIn);
  const [sending, setSending] = useState<Sending | null>(null);
  // The message whose reply failed.
  const [failed, setFailed] = useState<string | null>(null);
  // A draft being saved, removed or put back.
  const [marking, setMarking] = useState(false);
  // The draft that couldn't be saved or changed, and what to say.
  const [draftFailed, setDraftFailed] = useState<{ id: string; text: string } | null>(null);
  const open = useRef(true);
  // One message at a time: the agent shares its callbacks and its abort between runs.
  const inFlight = useRef(false);
  // Moves on with each thread opened or message sent, so an older read of a thread's history isn't shown.
  const shown = useRef(0);
  // Settles once the run in flight has ended.
  const runEnded = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    send.current = auth.authorizedFetch;
  });

  useEffect(() => {
    if (!userId) return;
    // LangChain loads only once Study AI opens.
    const { startStudyAi } = require('./session') as typeof import('./session');
    const started = startStudyAi(userId, (path, init) => send.current(path, init));
    open.current = true;
    setSession(started);
    if (goOnIn && getDocument(appDatabase(), userId, goOnIn)) {
      void started.agent
        .threadHistory(goOnIn)
        .then((messages) => {
          if (!open.current || !messages.length) return;
          setThreadId(goOnIn);
          setHistory(messages);
        })
        .finally(() => setOpened(true));
    } else setOpened(true);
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

  /** Sends a message unless one is on its way, and says whether it was taken. */
  function sendMessage(text: string) {
    const message = text.trim();
    if (!message || !session || !opened || inFlight.current) return false;
    inFlight.current = true;
    shown.current++;
    setFailed(null);
    setSending({ message, working: starting });
    runEnded.current = run(session, message).finally(() => {
      inFlight.current = false;
    });
    return true;
  }

  /** Opens the quiz the model asks for in a thread and gives its title, or null when there is nothing to quiz on. */
  async function startQuiz(request: Parameters<typeof askedScope>[0], threadId: string) {
    const scope = askedScope(request, over);
    const material = scope && (await covered(userId!, scope));
    if (!material || !open.current) return null;
    followEnd(threadId, runEnded.current);
    openQuiz(scope, threadId);
    return material.title;
  }

  async function run(session: StudyAiSession, message: string) {
    let id = threadId;
    let ok = true;
    try {
      const context = over && (await readOpenDocument(userId!, over).catch(() => null));
      // Closed while the note settled: the message is in the field when Study AI opens there again.
      if (!open.current) return;
      if (!id) {
        id = await session.agent.createThread('New thread');
        if (!open.current) {
          // Closed while it was being made, so nothing will ever be said in it.
          await session.dropThread(id);
          return;
        }
        setThreadId(id);
        session.nameThread(id, message).catch(() => {});
      }
      const thread = id;
      const { onToken, onStatus, onToolEnd } = followRun((working) => setSending({ message, working }));
      const onQuiz = (request: Parameters<typeof askedScope>[0]) => startQuiz(request, thread);
      await session.agent.sendMessage(message, thread, { onToken, onStatus, onToolEnd, onQuiz, attachments: context?.attachments });
    } catch (error) {
      console.error('Study AI couldn’t answer.', error);
      ok = false;
    }
    const messages = id ? await session.agent.threadHistory(id).catch(() => null) : null;
    if (!open.current) return;
    // The thread holds at least the message sent, unless it couldn't be read.
    if (messages?.length) setHistory(messages);
    if (!ok) setFailed(message);
    setSending(null);
  }

  /**
   * Shows an earlier thread, which the next message continues, and says whether it did: not while a message is on its
   * way, nor once another thread is chosen or a message sent before it is read.
   */
  async function openThread(id: string) {
    if (!session || inFlight.current) return false;
    const opening = ++shown.current;
    const messages = await session.agent.threadHistory(id);
    if (!open.current || opening !== shown.current) return false;
    setThreadId(id);
    setHistory(messages);
    setFailed(null);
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
    failed,
    send: sendMessage,
    openThread,
    /** A message or a change to a draft is on its way. */
    busy: sending !== null || marking,
    draftFailed,
    drafts,
  };
}

export type StudyAi = ReturnType<typeof useStudyAi>;
