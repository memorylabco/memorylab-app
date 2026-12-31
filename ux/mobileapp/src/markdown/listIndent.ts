import { listLines } from '@memorylab/core';

const MARKER = /^( *)([-+*]|\d{1,9}[.)])( +|$)/;
const RULE = /^ *([-*_])(?: *\1){2,} *$/;
const FENCE = /^ *(`{3,}|~{3,})/;
const HEADING = /^ *#{1,6}(?:\s|$)/;

/** An item a line can be under: how far in it is and what is under it starts, and by how much that moves. */
type Item = { indent: number; start: number; moved: number };

const indentOf = (line: string) => line.length - line.trimStart().length;

// Markdown takes a bullet of another character, or a number with another mark after it, as another list.
const kindOf = (line: string) => (RULE.test(line) ? undefined : MARKER.exec(line)?.[2].slice(-1));

/** The lines of the list `src` starts with, or nothing where it starts with something else. */
export function linesOfList(src: string): string[] | undefined {
  const [first] = /^[^\n]*/.exec(src)!;
  const kind = kindOf(first);
  const indent = indentOf(first);
  if (!kind || indent > 3) return undefined;
  return listLines(src, (line, afterBlank) => {
    if (indentOf(line) >= indent + 2) return false;
    if (RULE.test(line) || HEADING.test(line) || FENCE.test(line)) return true;
    const other = kindOf(line);
    return other ? other !== kind : afterBlank;
  });
}

/** How far in the lines under an item start, where that is less than its text, or else where its text starts. */
function startUnder(lines: string[], from: number, indent: number, text: number): number {
  let start = text;
  for (let at = from; at < lines.length; at += 1) {
    if (!lines[at].trim()) continue;
    if (indentOf(lines[at]) < indent + 2) break;
    start = Math.min(start, indentOf(lines[at]));
  }
  return start;
}

/**
 * A list's lines, with those under an item moved in to where its text starts. The editor saved them two spaces in
 * under any marker, which markdown reads as outside a numbered item. The lines of a block of code move together.
 */
export function withItemsIndented(lines: string[]): string[] {
  const items: Item[] = [];
  let fence: string | undefined;
  return lines.map((line, at) => {
    if (!line.trim()) return line;
    const indent = indentOf(line);
    const shifted = (moved = 0) => (moved ? `${' '.repeat(moved)}${line}` : line);
    if (fence && indent >= (items.at(-1)?.start ?? 0)) {
      const mark = FENCE.exec(line)?.[1];
      if (mark?.startsWith(fence) && line.trim() === mark) fence = undefined;
      return shifted(items.at(-1)?.moved);
    }
    while (items.length && indent < items.at(-1)!.indent + 2) items.pop();
    const { start: under = 0, moved = 0 } = items.at(-1) ?? {};
    // Markdown reads a line this far in as code, or as more of the text above.
    if (indent >= under + 4) return shifted(moved);
    let read = 0;
    for (let marker = RULE.test(line) ? null : MARKER.exec(line); marker; marker = MARKER.exec(line.slice(read))) {
      const text = read + marker[1].length + marker[2].length + 1;
      const start = startUnder(lines, at + 1, read + marker[1].length, text);
      items.push({ indent: read + marker[1].length, start, moved: moved + text - start });
      read += marker[0].length;
      if (!marker[3]) break;
    }
    // An item can open with a block of code.
    fence = FENCE.exec(line.slice(read))?.[1];
    return shifted(moved);
  });
}
