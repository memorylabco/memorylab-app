import type { ContentDocument } from './contentDocument';
import type { Exercise, ExerciseKind } from './exercises';
import { localDate } from './reviewDays';
import type { ReviewRating } from './reviewRating';

export const reviewType = 'review';

export type Review = Pick<ContentDocument, 'id' | 'userId' | 'contentType'> & {
  noteId: string;
  date: string;
  rating: ReviewRating;
  reviewedAt: string;
  exercise: ExerciseKind;
  /** Null unless the exercise was relate. */
  connectionId: string | null;
};

/**
 * A review saved before exercises were recorded has no exercise or connection. It asked for its note on its own,
 * by a kind not known, as no app asked through a connection then.
 */
export type SavedReview = Omit<Review, 'exercise' | 'connectionId'> &
  Partial<Pick<Review, 'exercise' | 'connectionId'>> &
  Partial<Pick<ContentDocument, '_deleted'>>;

/**
 * The document that records a rating of a note on the local calendar day `time` falls on.
 * Its id comes from the note and the date alone, so a later rating that day replaces it.
 */
export function reviewDocument(userId: string, noteId: string, rating: ReviewRating, time: Date, exercise: Exercise): Review {
  const date = localDate(time);
  return {
    id: `${reviewType}-${noteId}-${date}`,
    userId,
    contentType: reviewType,
    noteId,
    date,
    rating,
    reviewedAt: time.toISOString(),
    exercise: exercise.kind,
    connectionId: exercise.kind === 'relate' ? exercise.connectionId : null,
  };
}

const later = (a: SavedReview, b: SavedReview) =>
  a.date !== b.date ? a.date > b.date : a.reviewedAt > b.reviewedAt;

/** The notes reviewed on each date, by the date each review was saved with. */
export function reviewsPerDay(reviews: Iterable<SavedReview>): Map<string, number> {
  const notesByDate = new Map<string, Set<string>>();
  for (const review of reviews) {
    if (review._deleted) continue;
    const notes = notesByDate.get(review.date) ?? new Set<string>();
    notes.add(review.noteId);
    notesByDate.set(review.date, notes);
  }
  return new Map([...notesByDate].map(([date, notes]) => [date, notes.size]));
}

/**
 * The latest review of each note that was marked Hard or Forgot in it, on one of the last `days` dates with a review,
 * most recent first.
 */
export function hardReviews(reviews: Iterable<SavedReview>, days: number): SavedReview[] {
  const latest = new Map<string, SavedReview>();
  const dates = new Set<string>();
  for (const review of reviews) {
    if (review._deleted) continue;
    dates.add(review.date);
    const current = latest.get(review.noteId);
    if (!current || later(review, current)) latest.set(review.noteId, review);
  }
  const lastDays = new Set([...dates].sort().reverse().slice(0, days));
  return [...latest.values()]
    .filter((review) => review.rating !== 'Easy' && lastDays.has(review.date))
    .sort((a, b) => (later(a, b) ? -1 : 1));
}

/** The notes `hardReviews` are of. */
export const notesFoundHard = (reviews: Iterable<SavedReview>, days: number): string[] =>
  hardReviews(reviews, days).map((review) => review.noteId);
