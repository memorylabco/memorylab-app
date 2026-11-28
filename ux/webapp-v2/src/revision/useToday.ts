import { localDate } from '@memorylab/core';
import { useCallback, useEffect, useState } from 'react';

/**
 * A time on the local day it is now, read again at midnight and when the page comes back into view.
 * `catchUp` moves to the day `now` falls on and says whether that changed the day.
 */
export function useToday(): { today: Date; catchUp: (now?: Date) => boolean } {
  const [today, setToday] = useState(() => new Date());
  const day = localDate(today);

  const catchUp = useCallback(
    (now: Date = new Date()) => {
      if (localDate(now) === day) return false;
      setToday(now);
      return true;
    },
    [day],
  );

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    // A timer can fire early, as when the computer sleeps, so it waits again until the day has changed.
    const wait = () => {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(() => {
        if (!catchUp()) wait();
      }, midnight.getTime() - now.getTime());
    };
    wait();
    const onShow = () => {
      if (document.visibilityState === 'visible') catchUp();
    };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, [catchUp]);

  return { today, catchUp };
}
