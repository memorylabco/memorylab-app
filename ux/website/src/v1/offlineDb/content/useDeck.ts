import { useState, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import databaseManager from '../database';
import { useCurrentUserId } from '../utils';
import { withDeckColor, type ContentDocument } from '@memorylab/core';
import { useLiveContentQuery } from './useContent';

export interface DeckDocument extends ContentDocument {
  contentType: 'deck';
  title: string;
  description?: string | null;
  topicId?: string | null;
  customization?: { color?: string; [key: string]: unknown } | null;
  isArchived?: boolean;
}

export function useGetDecks() {
  return useLiveContentQuery<DeckDocument>('deck', { isArchived: { $ne: true } });
}

export function useGetArchivedDecks() {
  return useLiveContentQuery<DeckDocument>('deck', { isArchived: true });
}

export function useGetDecksByTopic(topicId: string) {
  return useLiveContentQuery<DeckDocument>('deck', { topicId });
}

export function useCreateDeck() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = useCurrentUserId();

  const mutate = useCallback(
    async (deck: { title: string; description?: string; topicId?: string }) => {
      try {
        setIsLoading(true);
        setError(null);
        if (!userId) throw new Error('User not logged in');
        const collection = databaseManager.getContentCollection();
        const now = Date.now();
        const result = await collection.insert({
          id: uuidv4(),
          userId,
          contentType: 'deck',
          createdAt: now,
          updatedAt: now,
          ...deck,
        });
        setIsLoading(false);
        return result.toJSON() as DeckDocument;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Failed to create deck';
        setError(errorMsg);
        setIsLoading(false);
        throw new Error(errorMsg);
      }
    },
    [userId]
  );

  return [mutate, { isLoading, error }] as const;
}

export function useUpdateDeck() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string, updates: Partial<DeckDocument>) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Deck not found');
      const result = await doc.patch({ ...updates, updatedAt: Date.now() });
      setIsLoading(false);
      return result.toJSON() as DeckDocument;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to update deck';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}

export function useColorDeck() {
  const mutate = useCallback(async (id: string, color: string) => {
    const doc = await databaseManager.getContentCollection().findOne(id).exec();
    if (!doc) throw new Error('Deck not found');
    await doc.patch({ customization: withDeckColor(doc.toJSON(), color), updatedAt: Date.now() });
  }, []);

  return [mutate] as const;
}

export function useDeleteDeck() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Deck not found');
      await doc.patch({ _deleted: true, updatedAt: Date.now() });

      // Unlink all notes associated with this deck
      const linkedNotes = await collection.find({ selector: { topicId: id } }).exec();
      await Promise.all(linkedNotes.map((d: any) => d.patch({ topicId: null, updatedAt: Date.now() })));

      setIsLoading(false);
      return { success: true };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to delete deck';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}
