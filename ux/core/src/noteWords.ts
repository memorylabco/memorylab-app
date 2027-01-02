export type NoteText = { title: string; content: string };

// Chinese and Japanese put no spaces between words, so each character counts as one.
const UNSPACED = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g;

/** The words of a note that decide its suggestions; links are left out, so adding one doesn't count as a change. */
export function noteWords({ title, content }: NoteText): string[] {
  return `${title} ${content.replace(/\[\[[^\]]*\]\]/g, ' ')}`
    .toLowerCase()
    .replace(UNSPACED, ' $& ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** The fewest words a note is sent to the AI with. */
export const MIN_WORDS = 3;

/** A change is substantial when at least a fifth of the words, and at least three, were added or removed. */
export function changedSubstantially(before: string[], after: string[]): boolean {
  const counts = new Map<string, number>();
  for (const word of before) counts.set(word, (counts.get(word) ?? 0) + 1);
  for (const word of after) counts.set(word, (counts.get(word) ?? 0) - 1);
  let changed = 0;
  for (const count of counts.values()) changed += Math.abs(count);
  return changed >= Math.max(MIN_WORDS, Math.ceil(Math.max(before.length, after.length) / 5));
}
