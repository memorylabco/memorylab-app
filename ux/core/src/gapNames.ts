const counted = (count: number, unit: string) => `${count} ${count === 1 ? unit : `${unit}s`}`;

const inDays = (days: number) => counted(days, 'day');
const inWeeks = (days: number) => counted(Math.round(days / 7), 'week');
const inMonths = (days: number) => counted(Math.round(days / 30), 'month');
const inYears = (days: number) => counted(Math.round(days / 365), 'year');

function names(days: number): string[] {
  if (days < 30) return [inDays(days)];
  const finer = [inMonths(days), inWeeks(days), inDays(days)];
  // Twelve months would read as a different gap from a year.
  return days >= 345 ? [inYears(days), ...finer] : finer;
}

/** Each gap in the largest unit that keeps it apart from the others, such as "3 months", or "11 weeks" and "15 weeks". */
export function gapNames<K extends string>(gaps: Record<K, number>): Record<K, string> {
  const all = Object.values<number>(gaps);
  const name = (days: number) => {
    const others = all.filter((other) => other !== days).flatMap(names);
    return names(days).find((own) => !others.includes(own)) ?? inDays(days);
  };
  return Object.fromEntries(Object.entries<number>(gaps).map(([key, days]) => [key, name(days)])) as Record<K, string>;
}
