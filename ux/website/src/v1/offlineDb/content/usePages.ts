import { useState, useCallback, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import type { Subscription } from 'rxjs';
import databaseManager from '../database';
import { useCurrentUserId } from '../utils';
import type { ContentDocument } from '@memorylab/core';
import { useLiveContentQuery } from './useContent';

export type PageStatus = 'unindexed' | 'queued' | 'indexed' | 'failed';

export interface PageDocument extends ContentDocument {
  contentType: 'page';
  title: string;
  topicId?: string | null;
  content?: object | null;     // TipTap JSON AST
  status?: PageStatus | null;
}

export function useGetPages() {
  return useLiveContentQuery<PageDocument>('page');
}

export function useGetArchivedPages() {
  return useLiveContentQuery<PageDocument>('page', { isArchived: true });
}

export function useGetPage(id: string | null | undefined) {
  const [data, setData] = useState<PageDocument | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || !databaseManager.isInitialized()) {
      setData(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const collection = databaseManager.getContentCollection();
    const subscription: Subscription = collection
      .findOne({ selector: { id, contentType: 'page', _deleted: { $ne: true } } })
      .$.subscribe({
        next: (doc: any) => {
          setData(doc ? (doc.toJSON() as PageDocument) : null);
          setIsLoading(false);
          setError(null);
        },
        error: (err: any) => {
          setError(err instanceof Error ? err.message : 'Failed to fetch page');
          setIsLoading(false);
        },
      });

    return () => subscription.unsubscribe();
  }, [id]);

  return { data, isLoading, error };
}

export function useCreatePage() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = useCurrentUserId();

  const mutate = useCallback(
    async (page: { title: string; topicId?: string; content?: object }) => {
      try {
        setIsLoading(true);
        setError(null);
        if (!userId) throw new Error('User not logged in');
        const collection = databaseManager.getContentCollection();
        const now = Date.now();
        const result = await collection.insert({
          id: uuidv4(),
          userId,
          contentType: 'page',
          createdAt: now,
          updatedAt: now,
          ...page,
        });
        setIsLoading(false);
        return result.toJSON() as PageDocument;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Failed to create page';
        setError(errorMsg);
        setIsLoading(false);
        throw new Error(errorMsg);
      }
    },
    [userId]
  );

  return [mutate, { isLoading, error }] as const;
}

export function useUpdatePage() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string, updates: Partial<PageDocument>) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Page not found');
      const result = await doc.patch({ ...updates, updatedAt: Date.now() });
      setIsLoading(false);
      return result.toJSON() as PageDocument;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to update page';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}

export function useDeletePage() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Page not found');
      await doc.patch({ _deleted: true, updatedAt: Date.now() });
      setIsLoading(false);
      return { success: true };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to delete page';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}
