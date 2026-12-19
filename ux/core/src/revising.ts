import type { ContentDocument } from './contentDocument';

/** Whether a note comes up for revision: one a person stopped revising has no due date. */
export function isRevising(note: ContentDocument): boolean {
  return typeof note.reviewData?.nextReviewDate === 'string';
}
