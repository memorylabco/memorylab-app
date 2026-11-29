import { useState, useCallback, useMemo } from 'react';
import { v4 as uuidv4 } from 'uuid';
import databaseManager from '../database';
import { useCurrentUserId } from '../utils';
import type { ContentDocument } from '@memorylab/core';
import { useLiveContentQuery } from './useContent';
import { initializeReviewData, calculateReviewData } from '@memorylab/core';
import type { ReviewResponse } from '@memorylab/core';
import { AlreadyReviewedError } from '../errors';
import { useGetUserSettings } from './useSettings';
import { useGetArchivedDecks } from './useDeck';
import { outsideArchivedDecks } from '../../utils/archivedDecks';
import { recordReviewDay } from './reviewDays';

export interface NoteDocument extends ContentDocument {
  contentType: 'note';
  title: string;
  content: string;
  noteContentType?: number;
  aiEnriched?: boolean;
  reviewData?: {
    easeFactor: number;
    interval: number;
    repetitions: number;
    nextReviewDate: string;
    lastReviewDate?: string;
    createdAt: string;
    updatedAt: string;
  };
  tags?: string[];
  isArchived?: boolean;
  // Set when a note is reviewed via an off-schedule practice session (e.g. "Start a
  // Practice" on Difficult Notes), never by a real scheduled review. Deliberately
  // separate from reviewData - practice never touches the SM2 state - and used only
  // to temporarily hide a note from Difficult Notes until its next real review lands.
  lastPracticedDate?: string;
  flashcard?: { front?: string; back?: string; hint?: string };
  cloze?: { title?: string; text?: string; answers: string[] };
  topicId?: string | null;
  referenceId?: string | null;
}

export function useGetNotes() {
  return useLiveContentQuery<NoteDocument>('note', { isArchived: { $ne: true } });
}

export function useGetArchivedNotes() {
  return useLiveContentQuery<NoteDocument>('note', { isArchived: true });
}

export function useGetDueNotes() {
  const [now, setNow] = useState(() => new Date().toISOString());
  const selector = useMemo(() => ({
    isArchived: { $ne: true },
    'reviewData.nextReviewDate': { $lte: now },
  }), [now]);
  const due = useLiveContentQuery<NoteDocument>('note', selector);
  const archivedDecks = useGetArchivedDecks();
  const data = useMemo(() => outsideArchivedDecks(due.data, archivedDecks.data), [due.data, archivedDecks.data]);
  const refetch = useCallback(() => setNow(new Date().toISOString()), []);
  return {
    data,
    isLoading: due.isLoading || archivedDecks.isLoading,
    error: due.error ?? archivedDecks.error,
    refetch,
  };
}

export function useCreateNote() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = useCurrentUserId();
  const mutate = useCallback(
    async (note: Partial<NoteDocument>) => {
      try {
        setIsLoading(true);
        setError(null);
        if (!userId) throw new Error('User not logged in');
        const collection = databaseManager.getContentCollection();
        const now = Date.now();
        const result = await collection.insert({
          id: uuidv4(),
          userId,
          contentType: 'note',
          createdAt: now,
          updatedAt: now,
          reviewData: note.reviewData || initializeReviewData(),
          ...note,
        });
        setIsLoading(false);
        return result.toJSON() as NoteDocument;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Failed to create note';
        setError(errorMsg);
        setIsLoading(false);
        throw new Error(errorMsg);
      }
    },
    [userId]
  );

  return [mutate, { isLoading, error }] as const;
}

export function useUpdateNote() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string, updates: Partial<NoteDocument>) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Note not found');
      const result = await doc.patch({ ...updates, updatedAt: Date.now() });
      setIsLoading(false);
      return result.toJSON() as NoteDocument;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to update note';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}

export function useDeleteNote() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(id).exec();
      if (!doc) throw new Error('Note not found');
      await doc.patch({ _deleted: true, updatedAt: Date.now() });
      setIsLoading(false);
      return { success: true };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to delete note';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, []);

  return [mutate, { isLoading, error }] as const;
}

export function useSubmitReview() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: settings } = useGetUserSettings();

  const mutate = useCallback(async (noteId: string, response: ReviewResponse) => {
    try {
      setIsLoading(true);
      setError(null);
      const collection = databaseManager.getContentCollection();
      const doc = await collection.findOne(noteId).exec();
      if (!doc) throw new Error('Note not found');

      const noteData = doc.toJSON();

      // If another client already reviewed this note in the current cycle
      // (nextReviewDate has advanced past now), skip the SM2 update.
      const now = new Date().toISOString();
      if (noteData.reviewData?.nextReviewDate && noteData.reviewData.nextReviewDate > now) {
        setIsLoading(false);
        throw new AlreadyReviewedError();
      }

      const updatedReviewData = calculateReviewData(noteData.reviewData, response, settings.hardIntervalMultiplier);

      await doc.patch({ reviewData: updatedReviewData, updatedAt: Date.now() });
      await recordReviewDay(noteData.userId, new Date());

      setIsLoading(false);
      return {
        message: 'Review submitted successfully',
        nextReviewDate: updatedReviewData.nextReviewDate,
      };
    } catch (err) {
      if (err instanceof AlreadyReviewedError) throw err;
      const errorMsg = err instanceof Error ? err.message : 'Failed to submit review';
      setError(errorMsg);
      setIsLoading(false);
      throw new Error(errorMsg);
    }
  }, [settings.hardIntervalMultiplier]);

  return [mutate, { isLoading, error }] as const;
}
