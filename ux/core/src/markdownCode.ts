import { Lexer, Marked } from 'marked';

const FENCE_OR_SPAN = /(```|~~~)[\s\S]*?(?:\1|(?![\s\S]))|(`+)[^`][\s\S]*?\2/g;

// The page's own marked holds the note editor's extensions.
const marked = new Marked();
const plain = marked.defaults;

/** Where the markdown's code is, as pairs of its start and end: fenced, closed or not, indented, and in spans. */
export function codeIn(markdown: string): (readonly [start: number, end: number])[] {
  const blocks = new Lexer(plain).blockTokens(markdown, []);
  // Marked reads some line ends and tabs as others, and then its blocks don't say where they are.
  const placed = blocks.map((block) => block.raw).join('') === markdown;
  let at = 0;
  return (placed ? blocks : [{ type: 'text', raw: markdown }]).flatMap(({ type, raw }) => {
    const start = at;
    at += raw.length;
    if (type === 'code') return [[start, at] as const];
    return [...raw.matchAll(FENCE_OR_SPAN)].map((match) => [start + match.index, start + match.index + match[0].length] as const);
  });
}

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

/** The markdown with its code blanked out, each character in its place. */
export function withCodeBlank(markdown: string): string {
  let blank = markdown;
  for (const [start, end] of codeIn(markdown)) blank = blank.slice(0, start) + blank.slice(start, end).replace(/[^\n]/g, ' ') + blank.slice(end);
  return blank;
}

/** Which of the words are in a table, as marked reads the markdown they stand in. Each word is there once. */
export function wordsInTables(markdown: string, words: string[]): Set<string> {
  const found = new Set<string>();
  marked.walkTokens(new Lexer(plain).lex(markdown), (token) => {
    if (token.type === 'table') for (const word of words) if (token.raw.includes(word)) found.add(word);
  });
  return found;
}
