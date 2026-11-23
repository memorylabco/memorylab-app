import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

const refreshEvery = 60_000;

// Notes fall due as time passes, so the count goes up while a screen is in view and when the app comes back to the foreground.
export function useRefreshWhileOpen(): number {
  const [tick, setTick] = useState(0);
  useFocusEffect(
    useCallback(() => {
      const refresh = () => setTick((current) => current + 1);
      const timer = setInterval(refresh, refreshEvery);
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') refresh();
      });
      return () => {
        clearInterval(timer);
        subscription.remove();
      };
    }, []),
  );
  return tick;
}
