import { useEffect, useRef, useState } from 'react';

import { appDatabase } from '@/storage/appDatabase';
import { useUserId } from '@/storage/useContent';
import { forgetWriting, keepRest, keepWriting, writingLeft } from './keptWriting';

/** What was left in a place when the screen opened. */
export function useWritingLeft<T>(place: string): T | undefined {
  const userId = useUserId();
  const [left] = useState(() => writingLeft<T>(appDatabase(), userId, place));
  return left;
}

/**
 * Keeps a place's writing on the phone each time it changes, and forgets it once it is null. After `finish`, as it is
 * saved or discarded, nothing more is kept until `resume`.
 */
export function useKeepWriting(place: string, writing: object | null) {
  const userId = useUserId();
  const value = writing === null ? null : JSON.stringify(writing);
  const latest = useRef(value);
  const finished = useRef(false);

  const keep = (value = latest.current) => {
    if (value === null) forgetWriting(appDatabase(), userId, place);
    else keepWriting(appDatabase(), userId, place, value);
  };

  useEffect(() => {
    latest.current = value;
    if (!finished.current) keep();
  }, [userId, place, value]);

  return {
    /** Keeps writing the screen hasn't shown yet, as it closes. */
    keepLast: (writing: object | null) => {
      if (!finished.current) keep(writing === null ? null : JSON.stringify(writing));
    },
    finished: () => finished.current,
    finish: () => {
      finished.current = true;
    },
    resume: () => {
      finished.current = false;
      keep();
    },
    /** Keeps only the rest of what the place held, or nothing if that is null. */
    leave: (rest: object | null) => {
      finished.current = true;
      keepRest(appDatabase(), userId, place, rest);
    },
  };
}
