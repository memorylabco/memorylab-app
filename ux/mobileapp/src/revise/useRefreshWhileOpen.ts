import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

const refreshEvery = 60_000;

// Midnight, or a move to another time zone, changes which notes are due today.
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
