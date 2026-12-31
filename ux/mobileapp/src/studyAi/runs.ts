const ends = new Map<string, Promise<unknown>>();

/** Notes when a thread's run ends, which saves the thread as it does. */
export function followEnd(threadId: string, end: Promise<unknown>) {
  ends.set(threadId, end);
  const forget = () => {
    if (ends.get(threadId) === end) ends.delete(threadId);
  };
  end.then(forget, forget);
}

/** Settles once the thread's run has ended, or is undefined when none is under way. */
export const runEnd = (threadId: string) => ends.get(threadId);
