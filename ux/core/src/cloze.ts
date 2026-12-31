export type ClozePart = { text: string } | { answer: string; blank: number };

const PLAIN = /\{\{([^{}]+)\}\}/y;
// Reads a blank whose braces don't pair up, stopping at the first `}`.
const UNPAIRED = /\{\{([^}]+)\}\}/y;

/** The blank starting at `index`, if one does, whose own braces pair up, as a formula's do. A backslash before a brace makes it text. */
function paired(text: string, index: number): string | undefined {
  const start = index + 2;
  let open = 0;
  for (let at = start; at < text.length; at++) {
    const character = text[at];
    if (character === '\\') at++;
    else if (character === '{') open++;
    else if (character === '}' && open > 0) open--;
    else if (character === '}') return text[at + 1] === '}' && at > start ? text.slice(start, at) : undefined;
  }
  return undefined;
}

const read = (pattern: RegExp, text: string, index: number) => {
  pattern.lastIndex = index;
  return pattern.exec(text)?.[1];
};

/** A cloze's text cut at its blanks, each `{{answer}}`, which are numbered from 1. An answer can hold a formula with braces of its own. */
export function clozeParts(text: string): ClozePart[] {
  const parts: ClozePart[] = [];
  let last = 0;
  let blank = 0;
  for (let index = text.indexOf('{{'); index !== -1; index = text.indexOf('{{', index)) {
    const answer = read(PLAIN, text, index) ?? paired(text, index) ?? read(UNPAIRED, text, index);
    if (answer === undefined) {
      index++;
      continue;
    }
    if (index > last) parts.push({ text: text.slice(last, index) });
    parts.push({ answer, blank: ++blank });
    index = last = index + answer.length + 4;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** What each blank hides, as a card stores its answers. */
export const clozeAnswers = (text: string): string[] => clozeParts(text).flatMap((part) => ('answer' in part ? [part.answer.trim()] : []));

/** A cloze's text with each blank, its braces included, as `fill` gives it. */
export const fillBlanks = (text: string, fill: (answer: string) => string): string =>
  clozeParts(text)
    .map((part) => ('answer' in part ? fill(part.answer) : part.text))
    .join('');
