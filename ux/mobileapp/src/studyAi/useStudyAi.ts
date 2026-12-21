import type { Message } from '@memorylab/agent';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/auth/AuthProvider';
import type { StudyAiSession } from './session';

/** A message on its way, and the reply streamed for it so far. */
export type Sending = { message: string; reply: string };

/** Study AI's conversation on the screen: one thread, started by the first message. */
export function useStudyAi() {
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const send = useRef(auth.authorizedFetch);
  const [session, setSession] = useState<StudyAiSession | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<Message[]>([]);
  const [sending, setSending] = useState<Sending | null>(null);
  // The message whose reply failed.
  const [failed, setFailed] = useState<string | null>(null);
  const open = useRef(true);
  // One message at a time: the agent shares its callbacks and its abort between runs.
  const inFlight = useRef(false);
  // Moves on with each thread opened or message sent, so an older read of a thread's history isn't shown.
  const shown = useRef(0);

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
    return () => {
      open.current = false;
      started.agent.abort();
    };
  }, [userId]);

  /** Sends a message unless one is on its way, and says whether it was taken. */
  function sendMessage(text: string) {
    const message = text.trim();
    if (!message || !session || inFlight.current) return false;
    inFlight.current = true;
    shown.current++;
    setFailed(null);
    setSending({ message, reply: '' });
    void run(session, message).finally(() => {
      inFlight.current = false;
    });
    return true;
  }

  async function run(session: StudyAiSession, message: string) {
    let id = threadId;
    let ok = true;
    try {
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
      await session.agent.sendMessage(message, id, {
        onToken: (token) => setSending((current) => current && { ...current, reply: current.reply + token }),
      });
    } catch {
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

  return { ready: session !== null, threadId, history, sending, failed, send: sendMessage, openThread };
}

export type StudyAi = ReturnType<typeof useStudyAi>;
