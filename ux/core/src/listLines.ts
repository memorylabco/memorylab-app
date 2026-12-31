/**
 * The lines from the start of `src` to the end of the list it opens with, and the blank ones after it. `ends` says
 * whether a line that isn't blank is outside the list. No later line is read, so many lists take no longer than one.
 */
export function listLines(src: string, ends: (line: string, afterBlank: boolean) => boolean): string[] {
  const lines: string[] = [];
  let afterBlank = false;
  for (let start = 0; start <= src.length; ) {
    const newline = src.indexOf('\n', start);
    const end = newline < 0 ? src.length : newline;
    const line = src.slice(start, end);
    if (line.trim() && lines.length && ends(line, afterBlank)) break;
    afterBlank = !line.trim();
    lines.push(line);
    start = end + 1;
  }
  return lines;
}
