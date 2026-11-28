const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayOf = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate()).getTime();

/** "Archived today", "Archived yesterday", "Archived 3 Oct", or with the year when it isn't this year's. */
export function archivedOn(time: unknown, today: Date): string {
  if (typeof time !== 'number') return 'Archived';
  const on = new Date(time);
  const days = Math.round((dayOf(today) - dayOf(on)) / 86_400_000);
  if (days <= 0) return 'Archived today';
  if (days === 1) return 'Archived yesterday';
  const date = `${on.getDate()} ${months[on.getMonth()]}`;
  return `Archived ${on.getFullYear() === today.getFullYear() ? date : `${date} ${on.getFullYear()}`}`;
}
