const MARKER = /^( *)([-+*]|\d{1,9}[.)])( +|$)/;
const RULE = /^ *([-*_])(?: *\1){2,} *$/;
const FENCE = /^ *(`{3,}|~{3,})/;

/** An item a line can be under: how far in it and its text were, and by how much what is under it moves. */
type Item = { indent: number; text: number; moved: number };

const indentOf = (line: string) => line.length - line.trimStart().length;

/** How far in the lines under an item start, where that is less than its text, or else where its text starts. */
function startUnder(lines: string[], from: number, { indent, text }: Item): number {
  let start = text;
  for (const line of lines.slice(from)) {
    if (!line.trim()) continue;
    if (indentOf(line) < indent + 2) break;
    start = Math.min(start, indentOf(line));
  }
  return start;
}

/**
 * A list's lines, with those under an item moved in to where its text starts. The editor saved them two spaces in
 * under any marker, which markdown reads as outside a numbered item.
 */
export function withItemsIndented(lines: string[]): string[] {
  const items: Item[] = [];
  let fence: string | undefined;
  return lines.map((line, at) => {
    if (!line.trim()) return line;
    const indent = indentOf(line);
    if (!fence) while (items.length && indent < items.at(-1)!.indent + 2) items.pop();
    const moved = items.at(-1)?.moved ?? 0;
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      if (mark?.startsWith(fence) && line.trim() === mark) fence = undefined;
    } else if (mark) fence = mark;
    else {
      let start = 0;
      for (let marker = RULE.test(line) ? null : MARKER.exec(line); marker; marker = MARKER.exec(line.slice(start))) {
        const item = { indent: start + marker[1].length, text: start + marker[1].length + marker[2].length + 1, moved };
        items.push({ ...item, moved: moved + item.text - startUnder(lines, at + 1, item) });
        if (!marker[3]) break;
        start += marker[0].length;
      }
    }
    return moved ? `${' '.repeat(moved)}${line}` : line;
  });
}
