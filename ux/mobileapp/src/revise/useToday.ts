import { localDate } from '@memorylab/core';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** Now, read again when the local day changes, at midnight or on coming back to the foreground. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  const day = localDate(today);
  useEffect(() => {
    const check = () => {
      const now = new Date();
      if (localDate(now) !== day) setToday(now);
    };
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(check, midnight.getTime() - now.getTime());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [day]);
  return today;
}
