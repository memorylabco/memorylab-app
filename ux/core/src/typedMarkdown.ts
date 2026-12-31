/** Formatting that markdown typed up to the caret asks for: the text between two markers. */
export type TypedFormat = {
  mark: 'bold' | 'italic' | 'strike' | 'code';
  marker: string;
  content: string;
  /** Whether a number or a letter standing for one comes before it, as in `5 *3* 2`. */
  afterFactor: boolean;
};

const MARKS = [
  { marker: '**', mark: 'bold' },
  { marker: '__', mark: 'bold' },
  { marker: '~~', mark: 'strike' },
  { marker: '*', mark: 'italic' },
  { marker: '_', mark: 'italic' },
  { marker: '`', mark: 'code' },
] as const;

const FACTOR_BEFORE = /(?:^|[\s(=+\-*/^$|{[])(?:[\d.,]*\d|[\p{Script=Latin}\p{Script=Greek}]|\S*\))\s+$/u;
const FACTOR_FIRST = /^[-+]?(?:\d|\(|[\p{Script=Latin}\p{Script=Greek}](?![\p{L}\p{M}]))/u;
const WORD_CHARACTER = /^[\p{L}\p{M}\p{N}_]/u;
// What closes a list of arguments or a clause, or joins two values, isn't the first or last thing someone stresses.
const NOT_FIRST = /^[\s,;:.)\]}|&=]/;
const NOT_LAST = /[\s,=+\-/<([{|&^]$/;

/**
 * The formatting that `before`, the text up to the caret, ends by closing, or null where its markers are text: in a
 * sum, in code, or beside a space. `after` is the text the caret is in front of.
 */
export function typedFormat(before: string, after = ''): TypedFormat | null {
  for (const { marker, mark } of MARKS) {
    if (!before.endsWith(marker)) continue;
    const upTo = before.slice(0, -marker.length);
    const character = marker[0]!;
    const opened = upTo.lastIndexOf(character) + 1;
    const start = opened - marker.length;
    if (start < 0 || opened === upTo.length || upTo.slice(start, opened) !== marker) continue;
    const content = upTo.slice(opened);
    const above = upTo.slice(0, start);
    if (above && !/\s$/.test(above)) continue;
    if (mark === 'code' ? /^\s|\s$/.test(content) : NOT_FIRST.test(content) || NOT_LAST.test(content)) return null;
    // A name such as __init__.
    if (marker === '__' && /^\w+$/.test(content)) return null;
    const afterFactor = character === '*' && FACTOR_BEFORE.test(above);
    if (afterFactor && FACTOR_FIRST.test(content)) return null;
    const format = { mark, marker, content, afterFactor };
    return after && runsOn(format, after) ? null : format;
  }
  return null;
}

/** Whether the text right after the closing marker makes the markers part of a word, a name or a sum. */
export function runsOn({ mark, marker, content, afterFactor }: TypedFormat, next: string): boolean {
  if (mark === 'code' || !WORD_CHARACTER.test(next)) return false;
  return marker.startsWith('_') || afterFactor || !WORD_CHARACTER.test(content.slice(-1)) || /^\d/.test(next);
}

/** What starts a block as it is typed, each found in the text from the block's start to the caret. */
export const typedBlocks = {
  heading: /^(#{1,6})\s$/,
  blockquote: /^\s*>\s$/,
  bulletList: /^\s*([-+*])\s$/,
  // A number markdown gives back as typed: 01. would be saved as 1.
  orderedList: /^([1-9]\d{0,8})\.\s$/,
  codeBlock: /^(?:```|~~~)(?:\s|([a-z]+)?\n)$/,
  // Only once the line ends, since ___ and --- can open a sentence. A Mac types — for the first two of ---.
  horizontalRule: /^(?:-{3,}|—-|_{3,}|\*{3,})\n$/,
};
