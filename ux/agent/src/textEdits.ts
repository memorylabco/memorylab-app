import { NOTE_LINK } from '@memorylab/core';
import { codeIn } from '@memorylab/core/formulas';
import { diffWordsWithSpace } from 'diff';

export type Edit = { kind: 'same' | 'removed' | 'added'; text: string };

// Beyond this many changed words, or with less than this much kept, marking each word reads worse than the two texts.
const MOST_CHANGED = 2000;
const LEAST_KEPT = 0.6;

/** Leaves the ids out of the note links in unchanged text, which starts at `from` in `whole`, but not out of code. */
function withoutIds(text: string, from: number, whole: string): string {
  const code = codeIn(whole);
  return text.replace(NOTE_LINK, (link: string, _id: string, title: string, at: number) =>
    code.some(([start, end]) => from + at >= start && from + at < end) ? link : `[[${title}]]`,
  );
}

/** The words an edit changes, with the text around them, or null when it changes too many to compare, or keeps less than `leastKept` of the text. */
export function wordEdits(before: string, after: string, leastKept = 0): Edit[] | null {
  const parts = diffWordsWithSpace(before, after, { maxEditLength: MOST_CHANGED });
  if (!parts) return null;
  const kept = parts.reduce((sum, part) => sum + (part.added || part.removed ? 0 : part.value.length), 0);
  if (kept < leastKept * Math.min(before.length, after.length)) return null;
  const edits: Edit[] = [];
  let removed = '';
  let added = '';
  const flush = () => {
    const space = removed && added ? /[^\S\n]*$/.exec(removed)![0] : '';
    const shared = space && added.endsWith(space) ? space : '';
    const cut = (text: string) => text.slice(0, text.length - shared.length);
    if (cut(removed)) edits.push({ kind: 'removed', text: cut(removed) });
    if (cut(added)) edits.push({ kind: 'added', text: cut(added) });
    if (shared) edits.push({ kind: 'same', text: shared });
    removed = added = '';
  };
  let position = 0;
  parts.forEach((part, at) => {
    const from = position;
    if (!part.removed) position += part.value.length;
    if (part.removed) removed += part.value;
    else if (part.added) added += part.value;
    // A space between two changed words belongs to the change, so a changed phrase reads as one.
    else if ((removed || added) && at < parts.length - 1 && /^[^\S\n]+$/.test(part.value)) {
      removed += part.value;
      added += part.value;
    } else {
      flush();
      edits.push({ kind: 'same', text: withoutIds(part.value, from, after) });
    }
  });
  flush();
  return edits;
}

/** The words an edit changes, for a card to mark in the text, or null when it changes too much to mark word by word. */
export const textEdits = (before: string, after: string) => wordEdits(before, after, LEAST_KEPT);

// Written without spaces between words, so each character counts as one.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

const listed = (text: string) => [
  ...(text.match(UNSPACED) ?? []),
  ...text.replace(UNSPACED, ' ').split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)),
];
export const wordsIn = (text: string) => listed(text).length;

// Lines are said again at each letter typed in a card, so a larger edit is counted without lining the words up.
const MOST_COUNTED = 200;

/** How many of the words in one text the other doesn't have, or has fewer times. */
export function wordsMissing(before: string, after: string): number {
  const has = new Map<string, number>();
  for (const word of listed(after)) has.set(word, (has.get(word) ?? 0) + 1);
  return listed(before).filter((word) => {
    const count = has.get(word) ?? 0;
    if (count > 0) has.set(word, count - 1);
    return count === 0;
  }).length;
}

/** How many words an edit takes out without putting as many in their place, or for a large edit, how many it takes out. */
export function wordsRemoved(before: string, after: string): number {
  if (after.startsWith(before)) return 0;
  const parts = diffWordsWithSpace(before, after, { maxEditLength: MOST_COUNTED });
  if (!parts) return wordsMissing(before, after);
  let count = 0;
  let removed = '';
  let added = '';
  const flush = () => {
    count += Math.max(0, wordsIn(removed) - wordsIn(added));
    removed = added = '';
  };
  for (const part of parts) {
    if (part.removed) removed += part.value;
    else if (part.added) added += part.value;
    // A space between two changed words belongs to the change.
    else if (part.value.trim()) flush();
    else {
      removed += part.value;
      added += part.value;
    }
  }
  flush();
  return count;
}

const MARKS = /[\p{L}\p{N}\p{M}]+|\S/gu;

/** Whether an edit takes out, replaces or moves any of the text, spaces aside. */
export function losesText(before: string, after: string): boolean {
  const kept = after.match(MARKS) ?? [];
  let at = 0;
  for (const mark of before.match(MARKS) ?? []) {
    while (at < kept.length && kept[at] !== mark) at++;
    if (at++ >= kept.length) return true;
  }
  return false;
}
