// A code span keeps its backslashes, and stands before an escape, which could otherwise start inside it.
const SPAN_OR_ESCAPE = /(`+)(?!`)[\s\S]*?[^`]\1(?!`)|\\([!-/:-@[-`{-~])/g;
const FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;
const QUOTE = /^[ \t]*>[ \t]?/;
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s+|$)/;
const HEADING = /^\s*#{1,6}(?:\s|$)/;
const INDENTED = /^(?: {4}|\t)/;

const unescaped = (prose: string) => prose.replace(SPAN_OR_ESCAPE, (part: string, _marks?: string, character?: string) => character ?? part);

function closes(line: string, fence: string) {
  const marks = line.trim();
  return marks.length >= fence.length && marks === fence[0]!.repeat(marks.length);
}

/** A note's markdown without the backslashes that keep a character as text, as the editor writes them. Code keeps its own. */
export function withoutEscapes(markdown: string): string {
  if (!markdown.includes('\\')) return markdown;
  const read: string[] = [];
  let paragraph: string[] = [];
  let fence: { marks: string; quoted: boolean; indent: number } | undefined;
  // How far in the text of the list item is, or 0 outside a list.
  let item = 0;
  let wasQuoted = false;
  const endParagraph = () => {
    if (paragraph.length > 0) read.push(unescaped(paragraph.join('\n')));
    paragraph = [];
  };

  for (const source of markdown.split('\n')) {
    let line = source;
    let quoted = false;
    for (let quote = QUOTE.exec(line); quote && !(fence && !fence.quoted); quote = QUOTE.exec(line)) {
      quoted = true;
      line = line.slice(quote[0].length);
    }
    const indent = line.search(/\S/);
    // A block in a quote or a list item ends with it.
    if (fence && ((fence.quoted && !quoted) || (indent !== -1 && indent < fence.indent))) fence = undefined;
    if (fence) {
      read.push(source);
      if (closes(line, fence.marks)) fence = undefined;
      continue;
    }
    if (!line.trim()) {
      endParagraph();
      wasQuoted = false;
      read.push(source);
      continue;
    }
    if (quoted && !wasQuoted) endParagraph();
    wasQuoted = quoted;
    if (paragraph.length === 0 && indent === 0) item = 0;
    if (!item && INDENTED.test(line)) {
      // Indenting makes code only after a paragraph has ended.
      (paragraph.length > 0 ? paragraph : read).push(source);
      continue;
    }
    const whole = line.length;
    for (let marker = ITEM.exec(line); marker; marker = ITEM.exec(line)) {
      endParagraph();
      line = line.slice(marker[0].length);
      item = whole - line.length;
    }
    const opened = FENCE.exec(line);
    if (opened) {
      endParagraph();
      fence = { marks: opened[1]!, quoted, indent: line.length < whole || indent >= item ? item : 0 };
      read.push(source);
      continue;
    }
    const heading = HEADING.test(line);
    if (heading) endParagraph();
    paragraph.push(source);
    if (heading) endParagraph();
  }
  endParagraph();
  return read.join('\n');
}
