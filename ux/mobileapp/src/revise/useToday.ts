import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

const startOfTomorrow = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();

function read() {
  const today = new Date();
  // The end of the day changes with the phone's time zone too, even on the same date.
  return { today, ends: startOfTomorrow(today) };
}

/** Now, read again when the local day changes, at midnight or on coming back to the foreground. */
export function useToday(): Date {
  const [{ today, ends }, setDay] = useState(read);
  useEffect(() => {
    const check = () => {
      const next = read();
      if (next.ends !== ends) setDay(next);
    };
    const timer = setTimeout(check, ends - Date.now());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [ends]);
  return today;
}
