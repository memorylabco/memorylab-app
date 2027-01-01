import { Marked, type Tokens } from 'marked';

import { numberedListTokenizer, type MarkdownToken } from './noteMarkdown';

const NUMBER = /^\d+\.[^\S\n]+/;
// What ends the text of an item for TipTap, on a line below it.
const OTHER_BLOCK = /^\s*(?:$|[-+*]\s|\d+\.\s|>|```|~~~)/;

/** The items of the numbered list `src` is, each with its text, as TipTap's own tokenizer splits them, or nothing. */
function numberedItems(src: string): MarkdownToken | undefined {
  if (!NUMBER.test(src)) return undefined;
  const lines = src.split('\n');
  const starts = lines.flatMap((line, at) => (NUMBER.test(line) ? [at] : []));
  const items = starts.map((start, index) => {
    const [first = '', ...below] = lines.slice(start, starts[index + 1]);
    const end = below.findIndex((line) => OTHER_BLOCK.test(line));
    const raw = [first.replace(NUMBER, ''), ...(end < 0 ? below : below.slice(0, end))].join('\n').trim();
    return { type: 'list_item', raw: first, tokens: raw ? [{ type: 'paragraph', raw }] : [] };
  });
  return { type: 'list', items, raw: src };
}

const numberedList = numberedListTokenizer(numberedItems);

// The page's own marked holds the note editor's extensions.
const marked = new Marked({
  extensions: [
    {
      name: 'orderedList',
      level: 'block',
      start: (src) => (/^\s*\d+\.\s+/.test(src) ? 0 : undefined),
      tokenizer(src, tokens) {
        // The note editor reads an item's blocks as it does a note's own.
        const { top } = this.lexer.state;
        this.lexer.state.top = true;
        try {
          return numberedList(src, tokens as MarkdownToken[], this.lexer as never) as never;
        } finally {
          this.lexer.state.top = top;
        }
      },
    },
  ],
});

const BLOCKS = new Set(['blockquote', 'code', 'heading', 'hr', 'html', 'list', 'list_item', 'paragraph', 'table', 'text']);

/**
 * How the note editor reads the markdown: its blocks, to compare with another reading, and which of the words are in a
 * table. Each word is there once.
 */
export function readBlocks(markdown: string, words: string[] = []): { blocks: string; inTables: Set<string> } {
  const blocks: string[] = [];
  const inTables = new Set<string>();
  marked.walkTokens(marked.lexer(markdown), (token) => {
    if (BLOCKS.has(token.type)) blocks.push(token.type);
    if (token.type !== 'table') return;
    blocks.push(`${(token as Tokens.Table).header.length} by ${(token as Tokens.Table).rows.length}`);
    for (const word of words) if (token.raw.includes(word)) inTables.add(word);
  });
  return { blocks: blocks.join(), inTables };
}
