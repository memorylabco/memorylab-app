const CODE = /(```|~~~)[\s\S]*?(?:\1|(?![\s\S]))|(`+)[^`][\s\S]*?\2/g;

/** Where the markdown's fenced code, closed or not, and code spans are, as pairs of their start and end. */
export const codeIn = (markdown: string) => [...markdown.matchAll(CODE)].map((match) => [match.index, match.index + match[0].length] as const);

/** Changes the markdown outside its code. */
export function outsideCode(markdown: string, change: (text: string) => string): string {
  let at = 0;
  let changed = '';
  for (const [start, end] of codeIn(markdown)) {
    changed += change(markdown.slice(at, start)) + markdown.slice(start, end);
    at = end;
  }
  return changed + change(markdown.slice(at));
}
