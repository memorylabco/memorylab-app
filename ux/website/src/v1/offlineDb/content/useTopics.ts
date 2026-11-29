import { useState, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import databaseManager from '../database';
import { useCurrentUserId } from '../utils';
import type { ContentDocument } from '@memorylab/core';
import { useLiveContentQuery } from './useContent';

export interface TopicDocument extends ContentDocument {
  contentType: 'topic';
  title: string;
  description?: string | null;
  parentId?: string | null;
  customization?: { color?: string; icon?: string } | null;
}

export function useGetTopics() {
  return useLiveContentQuery<TopicDocument>('topic');
}

export function useCreateTopic() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = useCurrentUserId();

  const mutate = useCallback(
    async (topic: { title: string; description?: string; parentId?: string; customization?: { color?: string; icon?: string } }) => {
      try {
        setIsLoading(true);
        setError(null);
        if (!userId) throw new Error('User not logged in');
        const collection = databaseManager.getContentCollection();
        const now = Date.now();
        const result = await collection.insert({
          id: uuidv4(),
          userId,
          contentType: 'topic',
          createdAt: now,
          updatedAt: now,
          ...topic,
        });
        setIsLoading(false);
        return result.toJSON() as TopicDocument;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Failed to create topic';
        setError(errorMsg);
        setIsLoading(false);
        throw new Error(errorMsg);
      }
    },
    [userId]
  );

  return [mutate, { isLoading, error }] as const;
}

export function useUpdateTopic() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string, updates: Partial<TopicDocument>) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Topic not found');
      const result = await doc.patch({ ...updates, updatedAt: Date.now() });
      setIsLoading(false);
      return result.toJSON() as TopicDocument;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to update topic';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}

// Alias for backward compatibility — same as useUpdateTopic
export const usePatchTopic = useUpdateTopic;

export function useDeleteTopic() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Topic not found');
      await doc.patch({ _deleted: true, updatedAt: Date.now() });

      // Unlink all content associated with this topic
      const linkedDocs = await collection.find({ selector: { topicId: id } }).exec();
      await Promise.all(linkedDocs.map(d => d.patch({ topicId: null, updatedAt: Date.now() })));

      setIsLoading(false);
      return { success: true };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to delete topic';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}
