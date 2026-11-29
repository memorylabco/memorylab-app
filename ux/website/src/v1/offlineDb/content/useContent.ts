import { useState, useLayoutEffect } from 'react';
import type { Subscription } from 'rxjs';
import databaseManager from '../database';
import { useCurrentUserId } from '../utils';
import type { ContentDocument } from '@memorylab/core';

/**
 * Reactive query hook for the content collection, filtered by contentType and userId.
 * Additional selector properties can be provided for further filtering.
 */
export function useLiveContentQuery<T extends ContentDocument = ContentDocument>(
  contentType: string,
  additionalSelector?: Record<string, any>
): { data: T[]; isLoading: boolean; error: string | null } {
  const userId = useCurrentUserId();
  const [data, setData] = useState<T[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const selectorKey = JSON.stringify(additionalSelector);

  useLayoutEffect(() => {
    if (!databaseManager.isInitialized() || !userId) {
      setData([]);
      setIsLoading(false);
      return;
    }

    const collection = databaseManager.getContentCollection();
    const selector: Record<string, any> = {
      contentType,
      userId,
      _deleted: { $ne: true },
      ...additionalSelector,
    };

    setIsLoading(true);
    const subscription: Subscription = collection.find({ selector }).$.subscribe({
      next: (docs: any[]) => {
        setData(docs.map((doc: any) => doc.toJSON() as T));
        setIsLoading(false);
        setError(null);
      },
      error: (err: any) => {
        setError(err instanceof Error ? err.message : 'Query failed');
        setIsLoading(false);
      },
    });

    return () => subscription.unsubscribe();
  }, [contentType, userId, selectorKey]);

  return { data, isLoading, error };
}
