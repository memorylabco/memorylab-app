import { ENDS_ITEM, formulasIn, withBarsInFormulas, type FormulaPlace } from './formulas';
import { listLines } from './listLines';

/** A note's document in the editor's JSON, as TipTap's `getJSON()` gives it. */
export type NoteNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: NoteNode[];
};

/**
 * The editor's own markdown writer, the document it reads back from markdown with its schema's defaults filled in,
 * and the text it reads back as written, which is never escaped.
 */
export type NoteMarkdownCodec = {
  serialize: (doc: NoteNode) => string;
  read: (markdown: string) => NoteNode;
  readsAsWritten?: (text: NoteNode) => boolean;
  /** Whether the editor reads a formula's markdown as it is written, with every backslash. */
  readsFormulas?: boolean;
};

const ALL_PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]/g;
const INLINE_MARKUP = /[\\`*_[\]~<]/g;
const LINE_START_MARKUP = /^(?:[#>+\-=]|\d{1,9}(?=[.)]))/;

// How hard a block's typed text is escaped: not at all, only the brackets in a link's text, where markdown would read it
// as markup, or every punctuation mark.
type Escaping = 0 | 1 | 2 | 3;

const hasMark = (node: NoteNode, type: string) => node.marks?.some((mark) => mark.type === type) ?? false;

function escapeText(node: NoteNode, escaping: Escaping, atLineStart: boolean, codec: NoteMarkdownCodec): NoteNode {
  const text = node.text ?? '';
  if (hasMark(node, 'noteLinkBracket') || codec.readsAsWritten?.(node)) return node;
  if (hasMark(node, 'escapedCharacter')) {
    return { ...node, text: text.replace(ALL_PUNCTUATION, '\\$&'), marks: node.marks?.filter((mark) => mark.type !== 'escapedCharacter') };
  }
  if (escaping === 0) return node;
  if (escaping === 1) return hasMark(node, 'link') ? { ...node, text: text.replace(/[[\]]/g, '\\$&') } : node;
  if (escaping === 3) return { ...node, text: text.replace(ALL_PUNCTUATION, '\\$&') };
  const inline = text.replace(INLINE_MARKUP, '\\$&');
  return { ...node, text: atLineStart ? inline.replace(LINE_START_MARKUP, (start) => (/\d/.test(start) ? `${start}\\` : `\\${start}`)) : inline };
}

const isTextblock = (node: NoteNode) => node.type === 'paragraph' || node.type === 'heading';

// What no formula is part of: a character the note escaped, a link's brackets, or anything but text.
export const NOT_TEXT = '\ufffc';

/** Where the formulas are in a paragraph's content, each in text formatted alike throughout. */
export function formulasInContent(content: NoteNode[] = []): FormulaPlace[] {
  const pieces = content.map((node) => {
    const text = node.type === 'text' ? (node.text ?? '') : node.type === 'hardBreak' ? '\n' : NOT_TEXT;
    return hasMark(node, 'escapedCharacter') || hasMark(node, 'noteLinkBracket') ? NOT_TEXT.repeat(text.length) : text;
  });
  const starts: number[] = [];
  let length = 0;
  for (const piece of pieces) {
    starts.push(length);
    length += piece.length;
  }
  const within = (from: number, to: number) => {
    const at = starts.reduce((found, start, index) => (start <= from ? index : found), 0);
    return to <= starts[at]! + pieces[at]!.length;
  };
  return formulasIn(pieces.join('')).filter(({ from, to }) => within(from, to));
}

// The content with each formula's text on its own, to be written as it is.
function withFormulasApart(content: NoteNode[]): { node: NoteNode; formula: boolean }[] {
  const formulas = formulasInContent(content);
  let start = 0;
  return content.flatMap((node) => {
    const text = node.type === 'text' ? (node.text ?? '') : ' ';
    const from = start;
    start += text.length;
    const inside = formulas.filter((formula) => formula.from >= from && formula.to <= start);
    if (node.type !== 'text' || !inside.length) return [{ node, formula: false }];
    const parts: { node: NoteNode; formula: boolean }[] = [];
    let at = from;
    const add = (to: number, formula: boolean) => {
      if (to > at) parts.push({ node: { ...node, text: text.slice(at - from, to - from) }, formula });
      at = to;
    };
    for (const formula of inside) {
      add(formula.from, false);
      add(formula.to, true);
    }
    add(start, false);
    return parts;
  });
}

function escapeBlocks(node: NoteNode, escaping: Map<NoteNode, Escaping>, codec: NoteMarkdownCodec): NoteNode {
  if (isTextblock(node)) {
    const level = escaping.get(node) ?? 0;
    return {
      ...node,
      content:
        node.content &&
        (codec.readsFormulas ? withFormulasApart(node.content) : node.content.map((child) => ({ node: child, formula: false }))).map(({ node: child, formula }, index) =>
          child.type === 'text' && !formula ? escapeText(child, level, index === 0, codec) : child,
        ),
    };
  }
  return node.content ? { ...node, content: node.content.map((child) => escapeBlocks(child, escaping, codec)) } : node;
}

type Block = { node: NoteNode; key: string };

// Of a link pasted from a page, markdown keeps only where it goes and its title.
const attributesOf = ({ type, attrs = {} }: { type: string; attrs?: Record<string, unknown> }) =>
  type === 'link' ? [attrs.href, attrs.title ?? null] : attrs;

const markKey = (marks: NoteNode['marks']) =>
  JSON.stringify(
    (marks ?? [])
      .filter((mark) => mark.type !== 'escapedCharacter')
      .map((mark) => [mark.type, attributesOf(mark)])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  );

// What a reader sees of a block: where it sits, its kind, and its text with formatting.
function inlineKey(content: NoteNode[] = []) {
  const runs: [string, string][] = [];
  for (const child of content) {
    const run: [string, string] = child.type === 'text' ? [markKey(child.marks), child.text ?? ''] : [child.type ?? '', ''];
    const last = runs[runs.length - 1];
    if (child.type === 'text' && last && last[0] === run[0]) last[1] += run[1];
    else runs.push(run);
  }
  return JSON.stringify(runs);
}

function blocks(node: NoteNode, path = ''): Block[] {
  if (isTextblock(node) || node.type === 'codeBlock') {
    if (!node.content?.length) return [];
    return [{ node, key: `${path}/${node.type}:${JSON.stringify(node.attrs ?? {})}:${inlineKey(node.content)}` }];
  }
  return (node.content ?? []).flatMap((child) => blocks(child, `${path}/${node.type}`));
}

const isEmptyParagraph = (node: NoteNode | undefined) => node?.type === 'paragraph' && !node.content?.length;

// TipTap adds an empty paragraph after a last list or block, for the caret, and markdown can't hold one there.
function withoutTrailingEmptyParagraphs(doc: NoteNode): NoteNode {
  const content = [...(doc.content ?? [])];
  while (isEmptyParagraph(content[content.length - 1])) content.pop();
  return { ...doc, content };
}

/**
 * Writes a note's document as markdown that reads back as the editor shows it, the same on the web and the phone.
 * Text loaded from markdown goes out as it came in, and text the user typed is escaped only in the blocks where
 * markdown would otherwise read it as formatting.
 */
export function writeNoteMarkdown(shown: NoteNode, codec: NoteMarkdownCodec): string {
  const doc = withTablesAsRead(withoutTrailingEmptyParagraphs(shown), codec);
  const wanted = blocks(doc);
  const escaping = new Map<NoteNode, Escaping>();

  for (;;) {
    const markdown = codec.serialize(escapeBlocks(doc, escaping, codec));
    const read = blocks(codec.read(markdown));
    const splitLast = read.length > wanted.length;
    const misread = wanted
      .filter(({ key }, index) => read[index]?.key !== key || (splitLast && index === wanted.length - 1))
      .map(({ node }) => node);
    const raised = misread.filter((node) => (escaping.get(node) ?? 0) < 3);
    if (raised.length === 0) return markdown;
    for (const node of raised) escaping.set(node, ((escaping.get(node) ?? 0) + 1) as Escaping);
  }
}

// What a reader sees of a drawn table: each cell's text with formatting, and how its columns are aligned.
const tableKey = (table: NoteNode | undefined) =>
  JSON.stringify((table?.content ?? []).map((row) => (row.content ?? []).map((cell) => [cell.attrs?.align ?? null, inlineKey(cell.content?.[0]?.content)])));

const textOf = (node: NoteNode): string => node.text ?? (node.content ?? []).map(textOf).join('');

// The addresses a note gives below its text, which a link in a table can go by.
const addressesIn = (node: NoteNode): string[] =>
  node.type === 'markdownSource' ? [textOf(node)].filter((text) => /^\[[^\]]+\]:/.test(text)) : (node.content ?? []).flatMap(addressesIn);

// Marks each drawn table that still says what its markdown does, to be written as it was.
function withTablesAsRead(doc: NoteNode, codec: NoteMarkdownCodec): NoteNode {
  const addresses = addressesIn(doc);
  const marked = (node: NoteNode): NoteNode => {
    if (node.type !== 'table') return node.content ? { ...node, content: node.content.map(marked) } : node;
    const { source } = node.attrs ?? {};
    if (typeof source !== 'string' || tableKey(codec.read([source, ...addresses].join('\n\n')).content?.[0]) !== tableKey(node)) return node;
    return { ...node, attrs: { ...node.attrs, asRead: true } };
  };
  return marked(doc);
}

type Align = 'left' | 'center' | 'right' | null;

/** A table's cells, each as markdown, as a markdown table. The first row is its header, whose alignment its columns take. */
export function writeTable(rows: { text: string; align: Align }[][]): string {
  const width = Math.max(1, ...rows.map((row) => row.length));
  // A bar ends a cell unless an odd number of backslashes comes before it.
  const cell = (text = '') => text.replace(/\s*\n\s*/g, ' ').trim().replace(/(\\*)\|/g, (bar, before: string) => (before.length % 2 ? bar : `${before}\\|`));
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const columns = Array.from({ length: width }, (_, column) => column);
  const written = rows.map((row) => line(columns.map((column) => cell(row[column]?.text))));
  const rule = { left: ':---', center: ':---:', right: '---:' };
  const delimiter = line(columns.map((column) => rule[rows[0]?.[column]?.align as keyof typeof rule] ?? '---'));
  return [written[0] ?? line(columns.map(() => '')), delimiter, ...written.slice(1)].join('\n');
}

// Not an address between angle brackets, nor a sign.
const TAG = /(?:^|[^\\])<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?\/?>/i;

/**
 * Whether an editor can draw a markdown table and lose nothing: markdown drops a cell past the header's last, and a
 * tag in a cell, such as a line break or a list, needs more than the one line of text a drawn cell holds.
 */
export function canDrawTable(markdown: string): boolean {
  const [header = '', , ...rows] = markdown.split('\n').map((line) => line.trim());
  // A bar in a formula ends a cell to markdown, and not to a reader of formulas.
  if (withBarsInFormulas(markdown) !== markdown) return false;
  const width = cells(header).length;
  return rows.every((row) => cells(row).length <= width) && ![header, ...rows].some((row) => cells(row).some((cell) => TAG.test(cell)));
}

/** A table's rows of cell text as a markdown table, with its first row as the header. */
export function markdownTable(rows: string[][]): string {
  const width = Math.max(...rows.map((row) => row.length));
  const cell = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
  const line = (row: string[]) => `| ${Array.from({ length: width }, (_, column) => cell(row[column] ?? '')).join(' | ')} |`;
  const [header = [], ...body] = rows;
  return [line(header), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...body.map(line)].join('\n');
}

/** A list item as the editor's schema holds one: opening with a paragraph, an empty one where it opens with a block. */
export function withParagraphFirst(item: NoteNode): NoteNode {
  const content = item.content ?? [];
  return content[0]?.type === 'paragraph' ? item : { ...item, content: [{ type: 'paragraph' }, ...content] };
}

/** A list as the editor's schema holds one, with each of its items opening with a paragraph. */
export const withItemsOpeningWithParagraphs = (list: NoteNode): NoteNode => ({
  ...list,
  content: list.content?.map((item) => (item.type === 'listItem' ? withParagraphFirst(item) : item)),
});

/**
 * Whether the block at `index` in a list item is written after a blank line, without which a reader of markdown takes
 * it as part of the block above.
 */
export function followsBlankLine(item: NoteNode, index: number): boolean {
  const [opening, ...rest] = item.content ?? [];
  const block = rest[index - 1];
  const above = rest[index - 2];
  if (block?.type === 'paragraph' || above?.type === 'orderedList') return true;
  // A blank line after the marker alone ends the item.
  if (block?.type === 'markdownSource' || block?.type === 'table') return above !== undefined || !isEmptyParagraph(opening);
  // Only a list numbered from 1 can break into a paragraph, unless it is the item's first.
  return block?.type === 'orderedList' && above !== undefined && (block.attrs?.start ?? 1) !== 1;
}

/** A token of marked's, as TipTap's readers pass them. */
export type MarkdownToken = { type?: string; raw?: string; tokens?: MarkdownToken[]; items?: MarkdownToken[] };

type Lexer = { inlineTokens: (src: string) => MarkdownToken[]; blockTokens: (src: string) => MarkdownToken[] };
type Tokenize = (src: string, tokens: MarkdownToken[], lexer: Lexer) => MarkdownToken | undefined;

// A bar is part of a cell's text only after an odd number of backslashes.
function cells(row: string): string[] {
  const line = row.trim();
  const found = [''];
  let escaped = false;
  for (const character of line) {
    if (character === '|' && !escaped) found.push('');
    else found[found.length - 1] += character;
    escaped = character === '\\' && !escaped;
  }
  if (found.length > 1 && !found[0]!.trim()) found.shift();
  if (found.length > 1 && !found[found.length - 1]!.trim()) found.pop();
  return found;
}
const DELIMITER_CELL = /^[ \t]*:?-+:?[ \t]*$/;

function startsTable(header = '', delimiter = '') {
  const columns = cells(delimiter.trim());
  return header.includes('|') && columns.every((cell) => DELIMITER_CELL.test(cell)) && cells(header.trim()).length === columns.length;
}

const ONE_COLUMN = /^\s*(?:\|\s*:?-+:?\s*\|?|:?-+:?\s*\|)\s*$/;

/** How many of the lines from `at` are a markdown table, or 0. */
export function tableLength(lines: string[], at: number): number {
  // A table of one column needs a bar in only one of its first two lines, and its rows go on to a blank line.
  const oneColumn = ONE_COLUMN.test(lines[at + 1] ?? '');
  const headed = oneColumn && !!lines[at]?.trim() && !lines[at]!.includes('|');
  if (!headed && !startsTable(lines[at], lines[at + 1])) return 0;
  let end = at + 2;
  while (oneColumn ? lines[end]?.trim() : lines[end]?.includes('|')) end += 1;
  return end - at;
}

/** The text of each cell in a markdown table's rows, without the row under its header. */
export const tableCells = (table: string): string[][] =>
  table
    .split('\n')
    .filter((_, row) => row !== 1)
    .map((row) => cells(row).map((cell) => cell.replace(/\\\|/g, '|').trim()));

const NUMBER = /^\d+\.\s+/;
// Two spaces would put the number in a bullet above it.
const NUMBER_BELOW = /^ ?\d+\.\s+/;
const BLOCK_START = /^(?:[-+*]\s|>|#{1,6}\s|```|~~~)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

const NUMBER_ALONE = /^\s*\d+\.$/;

const indentOf = (line: string) => line.length - line.trimStart().length;

function withoutSharedIndent(lines: string[]) {
  const indent = Math.min(...lines.filter((line) => line.trim()).map(indentOf));
  return lines.map((line) => line.slice(Math.min(indent, indentOf(line))));
}

/**
 * A table's or a definition's markdown as the editor keeps it, without the indent of the item it is in, which its
 * first line may already have lost.
 */
export function markdownSourceText(raw: string): string {
  const [first = '', ...rest] = raw.replace(/\n+$/, '').split('\n');
  return (indentOf(first) ? withoutSharedIndent([first, ...rest]) : [first, ...withoutSharedIndent(rest)]).join('\n');
}

// A number with nothing after it is an item where it holds what is below it, or counts on from the item above it, and
// otherwise ends a sentence.
function withNumbersAloneAsItems(lines: string[]): string[] {
  const last = new Map<number, number>();
  return lines.map((line, index) => {
    const number = Number(/^\s*(\d+)\.(?:\s|$)/.exec(line)?.[1] ?? NaN);
    if (Number.isNaN(number)) return line;
    const indent = indentOf(line);
    const next = lines[index + 1] ?? '';
    const alone = NUMBER_ALONE.test(line);
    if (alone && last.get(indent) !== number - 1 && !(next.trim() && indentOf(next) > indent)) return line;
    last.set(indent, number);
    return alone ? `${line} ` : line;
  });
}

/**
 * The lines below an item's text, as markdown of their own: without the indent they share, whatever its width, and
 * with a blank line where markdown would run a line on into the text or the numbered list above it.
 */
function blocksBelow(lines: string[]): string {
  const written: string[] = [];
  let fence: string | null = null;
  let inNumbers = false;
  const own = withoutSharedIndent(lines);
  const items = withNumbersAloneAsItems(own);
  const formulas = formulasIn(own.join('\n'));
  let start = 0;
  for (const [index, line] of own.entries()) {
    const at = start;
    start += line.length + 1;
    // A line of a formula is no item, whatever it starts with.
    if (!fence && formulas.some(({ from, to }) => from < at && at < to)) {
      written.push(line);
      continue;
    }
    const [, mark] = FENCE.exec(line) ?? [];
    const numbered = !fence && NUMBER_BELOW.test(items[index]!);
    if (fence) {
      if (mark?.startsWith(fence) && line.trim() === mark) fence = null;
    } else {
      const starts = BLOCK_START.test(line);
      if (numbered ? !inNumbers : inNumbers && starts) written.push('');
      inNumbers = numbered || (inNumbers && !starts);
      if (mark) fence = mark;
    }
    written.push(numbered ? items[index]! : line);
  }
  // A space after the last number is all that makes it an item.
  return written.join('\n').replace(/^\s+/, '').replace(/\n\s*$/, '');
}

const RULE = /^(?:(?:- *){3,}|(?:\* *){3,}|(?:_ *){3,})$/;

const NUMBER_IN_BRACKET = /^\d{1,9}\)\s/;

// What ends the text an item opens with, when the line above doesn't.
const startsOtherBlock = (lines: string[], at: number) => {
  const line = lines[at]!.trimStart();
  return !line || BLOCK_START.test(line) || NUMBER.test(line) || NUMBER_IN_BRACKET.test(line) || RULE.test(line.trimEnd()) || startsTable(line, lines[at + 1]);
};

const STARTS_ITEM = /^\d+\.(?:\s|$)/;

/** Which of a numbered list's lines are inside a formula that an item's text holds, and so start nothing. */
function inFormulas(lines: string[]): boolean[] {
  const inside = lines.map(() => false);
  for (let from = 0; from < lines.length; ) {
    let to = from + 1;
    while (to < lines.length && lines[to]!.trim() && !STARTS_ITEM.test(lines[to]!)) to += 1;
    const formulas = formulasIn(lines.slice(from, to).join('\n'));
    let start = 0;
    for (let at = from; at < to; at += 1) {
      inside[at] = formulas.some((formula) => formula.from < start && start < formula.to);
      start += lines[at]!.length + 1;
    }
    from = to;
  }
  return inside;
}

/** How many of an item's lines are the text it opens with, where its marker is so wide. */
function openingLines(lines: string[], inFormula: boolean[], width: number): number {
  if (!lines[0]?.trim() || startsOtherBlock(lines, 0)) return 0;
  // Four spaces further in, a line is more of the text, whatever it starts with.
  const end = lines.findIndex((line, at) => at > 0 && !inFormula[at] && startsOtherBlock(lines, at) && (!line.trim() || indentOf(line) < width + 4));
  return end < 0 ? lines.length : end;
}

// TipTap may end a list at a line of an item's text that isn't indented with it, which markdown reads as more of it.
function withTextIndented(lines: string[], inFormula: boolean[]): string[] {
  let inText = false;
  return lines.map((line, at) => {
    if (/^\s*\d+\.\s+\S/.test(line)) inText = true;
    else if (inText && !inFormula[at]) inText = !startsOtherBlock(lines, at) && !ENDS_ITEM.test(line);
    return inText && /^\S/.test(line) && !NUMBER.test(line) ? `   ${line}` : line;
  });
}

const readsNothing: Lexer = { inlineTokens: () => [], blockTokens: () => [] };

/**
 * TipTap's tokenizer of numbered lists, with each item's blocks read again from its own lines. TipTap takes two
 * spaces off those lines, which loses text or misplaces blocks indented by any other width, and every number below
 * an item as a list of the item's own.
 */
export const numberedListTokenizer =
  (tokenize: Tokenize): Tokenize =>
  (src, tokens, lexer) => {
    // TipTap leaves out the items before the first one that isn't indented.
    if (!/^\d+\.(?:\s|$)/.test(src)) return undefined;
    const outside = (line: string) => /^\S/.test(line) && !STARTS_ITEM.test(line);
    const read = listLines(src, (line, afterBlank) => afterBlank && outside(line));
    const inFormula = inFormulas(read);
    const end = read.findIndex((line, at) => at > 0 && !inFormula[at] && outside(line) && ENDS_ITEM.test(line));
    const lines = end < 0 ? read : read.slice(0, end);
    // TipTap reads a number with nothing after it as text.
    const numbered = withNumbersAloneAsItems(lines);
    const list = tokenize(withTextIndented(numbered, inFormula).join('\n'), tokens, readsNothing);
    if (!list?.items) return undefined;

    const taken = (list.raw ?? '').split('\n').length;
    const starts = numbered.slice(0, taken).flatMap((line, index) => (NUMBER.test(line) ? [index] : []));
    const items = list.items.map((item, index) => {
      const own = lines.slice(starts[index], starts[index + 1] ?? taken);
      const content = own.map((line, at) => (at === 0 ? line.replace(/^\d+\.\s*/, '') : line));
      const [opening = '', ...rest] = content;
      const unindented = [opening, ...withoutSharedIndent(rest)];
      const at = starts[index]!;
      // A number with nothing after it is an item only where it was found to be one.
      const textLines = openingLines(
        [opening, ...numbered.slice(at + 1, at + own.length)],
        inFormula.slice(at, at + own.length),
        /^\d+\.\s/.exec(own[0]!)?.[0].length ?? 0,
      );
      // TipTap takes two characters off each line under an item, whatever they are.
      const above = unindented.slice(0, textLines).join('\n').trim();
      const below = content.slice(textLines);
      return {
        ...item,
        raw: own.join('\n'),
        tokens: [
          ...(above ? [{ type: 'paragraph', raw: above, tokens: lexer.inlineTokens(above) }] : []),
          ...(below.some((line) => line.trim()) ? lexer.blockTokens(blocksBelow(below)) : []),
        ],
      };
    });
    return { ...list, items, raw: lines.slice(0, taken).join('\n') };
  };
