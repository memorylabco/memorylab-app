type Due = { id: string; reviewData?: { nextReviewDate?: string } | null };

// ISO dates in UTC sort as strings.
export function byDueDate(a: Due, b: Due): number {
  const dueA = a.reviewData?.nextReviewDate ?? '';
  const dueB = b.reviewData?.nextReviewDate ?? '';
  return dueA.localeCompare(dueB) || a.id.localeCompare(b.id);
}
