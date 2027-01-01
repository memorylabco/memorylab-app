export const allLinesOf = (answer: string) => answer.replace(/\r\n?/g, '\n').split('\n');
export const linesOf = (answer: string) => allLinesOf(answer).filter((line) => line.trim() !== '');

// A marker the AI may start each line of a list with.
const LIST_MARKER = /^\s*(?:[-*+•]|\d{1,9}[.)])\s+/;

/** The answer's lines as list items, without the markers the AI wrote. */
export const listItems = (answer: string) =>
  linesOf(answer)
    .map((line) => line.replace(LIST_MARKER, '').trim())
    .filter(Boolean);
