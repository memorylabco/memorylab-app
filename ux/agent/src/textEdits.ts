import { codeIn } from '@memorylab/core/formulas';
import { diffWordsWithSpace } from 'diff';

export type Edit = { kind: 'same' | 'removed' | 'added'; text: string };

// Beyond this many changed words, or with less than this much kept, marking each word reads worse than the two texts.
const MOST_CHANGED = 2000;
const LEAST_KEPT = 0.6;

const LINK = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

/** Leaves the ids out of the note links in unchanged text, which starts at `from` in `whole`, but not out of code. */
function withoutIds(text: string, from: number, whole: string): string {
  const code = codeIn(whole);
  return text.replace(LINK, (link: string, _id: string, title: string, at: number) =>
    code.some(([start, end]) => from + at >= start && from + at < end) ? link : `[[${title}]]`,
  );
}

/** The words an edit changes, with the text around them, or null when it changes too much to mark word by word. */
export function textEdits(before: string, after: string): Edit[] | null {
  const parts = diffWordsWithSpace(before, after, { maxEditLength: MOST_CHANGED });
  if (!parts) return null;
  const kept = parts.reduce((sum, part) => sum + (part.added || part.removed ? 0 : part.value.length), 0);
  if (kept < LEAST_KEPT * Math.min(before.length, after.length)) return null;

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

// Written without spaces between words, so each character counts as one.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

const wordsIn = (text: string) =>
  (text.match(UNSPACED)?.length ?? 0) + text.replace(UNSPACED, ' ').split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** How many words an edit takes out without putting as many in their place. */
export function wordsRemoved(before: string, after: string): number {
  const parts = diffWordsWithSpace(before, after, { maxEditLength: MOST_CHANGED });
  if (!parts) return Math.max(0, wordsIn(before) - wordsIn(after));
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

/** Whether an edit takes out or replaces any of the text. */
export function losesText(before: string, after: string): boolean {
  if (after.includes(before)) return false;
  const parts = diffWordsWithSpace(before, after, { maxEditLength: MOST_CHANGED });
  return !parts || parts.some((part) => part.removed && part.value.trim() !== '');
}
