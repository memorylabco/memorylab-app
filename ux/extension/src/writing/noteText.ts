import { clozeOf, fillBlanks, flashcardOf, plainText } from '@memorylab/core';
import type { Draft } from '../saving/draft';

const ADDRESS = String.raw`(?:https?://|www\.)[A-Za-z0-9](?:[^\s<(]|\([^\s<()]*\))*(?:(?<crowded>(?=<))|(?!<))|[\w.+-]+@[\w-]+(?:\.[\w-]*[A-Za-z0-9])+`;
const MARKUP = new RegExp(String.raw`${ADDRESS}|(?<mark>[\\${'`'}*_\[\]~<&|$])`, 'g');
const LINE_START = /^(?:[#>+\-=]|[0-9]{1,9}(?=[.)]))/;

/** A line of a page's text as markdown that shows as that text. A bare address stays as it is, as the apps link it. */
const escaped = (line: string) =>
  line
    .replace(MARKUP, (found, ...rest) => {
      const { mark, crowded } = rest.at(-1) as Record<string, string | undefined>;
      if (mark !== undefined) return `\\${found}`;
      // The address would take in the backslash before the "<", which could then start a tag.
      return crowded === undefined ? found : `${found} `;
    })
    .replace(LINE_START, (start) => (/\d/.test(start) ? `${start}\\` : `\\${start}`));

/** The lines, each line break kept, where markdown would read one as a space. */
const withLineBreaks = (lines: string[]) =>
  lines.map((line, at) => (line && lines[at + 1] ? `${line}  ` : line));

const linesOf = (text: string) => text.trim().split(/\r\n|[\r\n\u2028\u2029]/).map((line) => line.trim());

const quoteOf = (text: string) =>
  withLineBreaks(linesOf(text).filter((line, at, lines) => line || lines[at - 1]).map(escaped))
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');

// Trimmed only at their ends, as markdown gives a line's indent a meaning.
const wordsOf = (text: string) => withLineBreaks(text.trim().split('\n').map((line) => line.trimEnd())).join('\n');

function sourceOf(address: string) {
  const { host, href } = new URL(address);
  // A parenthesis would end the markdown link early.
  return `Source: [${host}](${href.replaceAll('(', '%28').replaceAll(')', '%29')})`;
}

/** The note's markdown, laid out as the content API lays out a saved selection: the quote, the words, then the link. */
export const contentOf = (words: string, quote?: { text: string; url?: string }) =>
  [quote && quoteOf(quote.text), words.trim() && wordsOf(words), quote?.url && sourceOf(quote.url)].filter(Boolean).join('\n\n');

const longestTitle = 80;

/** How a text starts, to title its note with. */
function startOf(text: string) {
  const line = text.trim().split('\n')[0]!.replace(/\s+/g, ' ').trim();
  if (line.length <= longestTitle) return line;
  const start = line.slice(0, longestTitle);
  const end = start.lastIndexOf(' ');
  return `${(end > longestTitle / 2 ? start.slice(0, end) : start).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

/** A note's title, which the form doesn't ask for: how its card, its quote or its words start. */
export function titleOf(words: string, quote: string | undefined, card: Pick<Draft, 'flashcard' | 'cloze'>) {
  const front = flashcardOf(card)?.front;
  const cloze = clozeOf(card);
  const written = front ?? (cloze && (cloze.title || fillBlanks(cloze.text, (answer) => answer)));
  return startOf(written ? plainText(written) : (quote ?? plainText(words)));
}
