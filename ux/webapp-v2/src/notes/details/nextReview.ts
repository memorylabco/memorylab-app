import { isRevising, type ContentDocument } from '@memorylab/core';

import { localDays, shortDate } from '../../decks/deckRows';

const withinDays = 30;

/** When a stored note next comes up for revision, said beside its cards, or nothing for one taken out of revision. */
export function nextReview(note: ContentDocument, today: Date, deckArchived: boolean): string | undefined {
  if (note.isArchived === true) return 'Not in revision while archived';
  if (!isRevising(note)) return undefined;
  if (deckArchived) return 'Not in revision while its deck is archived';
  const time = new Date(note.reviewData!.nextReviewDate!);
  if (Number.isNaN(time.getTime())) return undefined;
  const days = localDays(today, time);
  if (days <= 0) return 'Next review today';
  if (days === 1) return 'Next review tomorrow';
  return days <= withinDays ? `Next review in ${days} days` : `Next review ${shortDate(time, today)}`;
}
