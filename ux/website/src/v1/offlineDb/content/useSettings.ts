import { useState, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import databaseManager from '../database';
import { useCurrentUserId } from '../utils';
import type { ContentDocument } from '@memorylab/core';
import { useLiveContentQuery } from './useContent';
import { toUtcTime } from '../../utils/datetime/converter';

export interface UserSettings {
  timezone?: string;
  reminderTime?: string;
  reminderUtcTime?: string | null;
  reminderEnabled?: boolean;
  revisionNotesCount?: number;
  defaultNoteMode?: string;
  betaFeaturesEnabled?: boolean;
  hardIntervalMultiplier?: number;
}

export interface SettingsDocument extends ContentDocument {
  contentType: 'settings';
  // Settings fields are stored flat at root level (consistent with ContentDocument design)
  timezone?: string;
  reminderTime?: string;
  reminderUtcTime?: string | null;
  reminderEnabled?: boolean;
  revisionNotesCount?: number;
  defaultNoteMode?: string;
  betaFeaturesEnabled?: boolean;
  hardIntervalMultiplier?: number;
}

/**
 * Get user settings (reactive).
 * Returns { data: settings, isLoading, error } where data is the settings
 * object (never null — defaults to {}).
 */
export function useGetUserSettings() {
  const { data, isLoading, error } = useLiveContentQuery<SettingsDocument>('settings');
  const doc = data[0];
  const settings: UserSettings = doc ? {
    timezone: doc.timezone,
    reminderTime: doc.reminderTime,
    reminderUtcTime: doc.reminderUtcTime,
    reminderEnabled: doc.reminderEnabled,
    revisionNotesCount: doc.revisionNotesCount,
    defaultNoteMode: doc.defaultNoteMode,
    betaFeaturesEnabled: doc.betaFeaturesEnabled,
    hardIntervalMultiplier: doc.hardIntervalMultiplier,
  } : {};
  return { data: settings, isLoading, error };
}

/**
 * Update user settings. Accepts a partial settings object and merges
 * it into the existing settings document. Creates the document if it
 * doesn't exist yet.
 */
export function useUpdateUserSettings() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = useCurrentUserId();

  const mutate = useCallback(
    async (updates: Partial<UserSettings>) => {
      try {
        setIsLoading(true);
        setError(null);
        if (!userId) throw new Error('User not logged in');

        const collection = databaseManager.getContentCollection();
        const existing = await collection
          .findOne({ selector: { contentType: 'settings', userId } })
          .exec();

        // Recompute reminderUtcTime whenever reminderTime or timezone changes
        if ('reminderTime' in updates || 'timezone' in updates) {
          const reminderTime = updates.reminderTime ?? existing?.get('reminderTime');
          const timezone = updates.timezone ?? existing?.get('timezone');
          if (reminderTime && timezone) {
            updates = { ...updates, reminderUtcTime: toUtcTime(reminderTime, timezone) };
          }
        }

        if (existing) {
          const result = await existing.patch({
            ...updates,
            updatedAt: Date.now(),
          });
          setIsLoading(false);
          return result.toJSON() as SettingsDocument;
        }

        // First time — create the settings document
        const now = Date.now();
        const result = await collection.insert({
          id: uuidv4(),
          userId,
          contentType: 'settings',
          createdAt: now,
          updatedAt: now,
          ...updates,
        });
        setIsLoading(false);
        return result.toJSON() as SettingsDocument;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Failed to update settings';
        setError(errorMsg);
        setIsLoading(false);
        throw new Error(errorMsg);
      }
    },
    [userId]
  );

  return [mutate, { isLoading, error }] as const;
}
