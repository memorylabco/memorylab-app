import { useState, useEffect } from 'react';
import type { MangoQuery } from 'rxdb';
import type { Subscription } from 'rxjs';
import databaseManager from './database';

/**
 * Hook to get and subscribe to current userId changes.
 * Triggers re-render when userId changes (login/logout).
 */
export function useCurrentUserId(): string | null {
  const [userId, setUserId] = useState<string | null>(databaseManager.getCurrentUserId());

  useEffect(() => {
    const unsubscribe = databaseManager.subscribeToUserIdChanges((newUserId) => {
      setUserId(newUserId);
    });

    // Sync initial value in case it changed between render and effect
    setUserId(databaseManager.getCurrentUserId());

    return unsubscribe;
  }, []);

  return userId;
}

/**
 * Build userId selector for queries.
 * Returns selector that matches current user's docs or anonymous docs (userId = null/undefined).
 */
export function buildUserIdSelector(userId: string | null): Record<string, any> {
  if (userId === null) {
    return { $or: [{ userId: { $exists: false } }, { userId: null }] };
  }
  return { userId };
}

/**
 * Reactive query hook for RxDB collections.
 * Subscribes to collection.find(query).$ and returns plain JSON results.
 * Automatically unsubscribes on unmount or when query changes.
 *
 * The query parameter must be memoized by callers (via useMemo) to avoid
 * re-subscription on every render.
 */
export function useLiveQuery<T>(
  collectionName: string,
  query: MangoQuery<T>
): { data: T[]; isLoading: boolean; error: string | null } {
  const [data, setData] = useState<T[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!databaseManager.isInitialized()) {
      setIsLoading(false);
      return;
    }

    const db = databaseManager.getDatabase();
    const collection = (db.collections as Record<string, any>)[collectionName];
    if (!collection) {
      setError(`Collection "${collectionName}" not found`);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const subscription: Subscription = collection.find(query).$.subscribe({
      next: (docs: any[]) => {
        setData(docs.map((doc: any) => doc.toJSON() as T));
        setIsLoading(false);
        setError(null);
      },
      error: (err: any) => {
        setError(err instanceof Error ? err.message : 'Query failed');
        setIsLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [collectionName, query]);

  return { data, isLoading, error };
}

/**
 * Reactive findOne query hook for RxDB collections.
 * Same as useLiveQuery but returns a single document or null.
 */
export function useLiveSingleQuery<T>(
  collectionName: string,
  query: MangoQuery<T>
): { data: T | null; isLoading: boolean; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!databaseManager.isInitialized()) {
      setIsLoading(false);
      return;
    }

    const db = databaseManager.getDatabase();
    const collection = (db.collections as Record<string, any>)[collectionName];
    if (!collection) {
      setError(`Collection "${collectionName}" not found`);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const subscription: Subscription = collection.findOne(query).$.subscribe({
      next: (doc: any) => {
        setData(doc ? (doc.toJSON() as T) : null);
        setIsLoading(false);
        setError(null);
      },
      error: (err: any) => {
        setError(err instanceof Error ? err.message : 'Query failed');
        setIsLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [collectionName, query]);

  return { data, isLoading, error };
}
