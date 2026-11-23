import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/auth/AuthProvider';

import { openAppDatabase, type Database } from './database';

// Queries aren't live, so a screen reads again each time it comes into view.
export function useStored<T>(read: (db: Database, userId: string) => T): T | undefined {
  const userId = useAuth().user?.id;
  const [value, setValue] = useState<T>();

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let current = true;
      openAppDatabase().then((db) => {
        if (current) setValue(() => read(db, userId));
      });
      return () => {
        current = false;
      };
    }, [userId, read]),
  );

  return value;
}
