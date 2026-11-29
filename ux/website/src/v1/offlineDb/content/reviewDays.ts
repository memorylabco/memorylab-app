import { reviewDay } from '@memorylab/core';
import databaseManager from '../database';

/** Saves the review day `time` falls on, unless this browser already holds it. */
export async function recordReviewDay(userId: string, time: Date): Promise<void> {
  const collection = databaseManager.getContentCollection();
  const day = reviewDay(userId, time);
  if (await collection.findOne(day.id).exec()) return;
  const now = Date.now();
  try {
    await collection.insert({ ...day, createdAt: now, updatedAt: now });
  } catch (err) {
    // Another tab can save it between the read and the insert.
    if ((err as { code?: string }).code !== 'CONFLICT') throw err;
  }
}
