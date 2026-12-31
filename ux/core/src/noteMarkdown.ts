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
};

const ALL_PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]/g;
const INLINE_MARKUP = /[\\`*_[\]~<]/g;
const LINE_START_MARKUP = /^(?:[#>+\-=]|\d{1,9}(?=[.)]))/;

// How hard a block's typed text is escaped: not at all, where markdown would read it as markup, or every punctuation mark.
type Escaping = 0 | 1 | 2;

const hasMark = (node: NoteNode, type: string) => node.marks?.some((mark) => mark.type === type) ?? false;

function escapeText(node: NoteNode, escaping: Escaping, atLineStart: boolean, codec: NoteMarkdownCodec): NoteNode {
  const text = node.text ?? '';
  if (hasMark(node, 'noteLinkBracket') || codec.readsAsWritten?.(node)) return node;
  if (hasMark(node, 'escapedCharacter')) {
    return { ...node, text: text.replace(ALL_PUNCTUATION, '\\$&'), marks: node.marks?.filter((mark) => mark.type !== 'escapedCharacter') };
  }
  if (escaping === 0) return node;
  if (escaping === 2) return { ...node, text: text.replace(ALL_PUNCTUATION, '\\$&') };
  const inline = text.replace(INLINE_MARKUP, '\\$&');
  return { ...node, text: atLineStart ? inline.replace(LINE_START_MARKUP, (start) => (/\d/.test(start) ? `${start}\\` : `\\${start}`)) : inline };
}

const isTextblock = (node: NoteNode) => node.type === 'paragraph' || node.type === 'heading';

function escapeBlocks(node: NoteNode, escaping: Map<NoteNode, Escaping>, codec: NoteMarkdownCodec): NoteNode {
  if (isTextblock(node)) {
    const level = escaping.get(node) ?? 0;
    return {
      ...node,
      content: node.content?.map((child, index) => (child.type === 'text' ? escapeText(child, level, index === 0, codec) : child)),
    };
  }
  return node.content ? { ...node, content: node.content.map((child) => escapeBlocks(child, escaping, codec)) } : node;
}

type Block = { node: NoteNode; key: string };

const markKey = (marks: NoteNode['marks']) =>
  JSON.stringify(
    (marks ?? [])
      .filter((mark) => mark.type !== 'escapedCharacter')
      .map((mark) => [mark.type, mark.attrs ?? {}])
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
  const doc = withoutTrailingEmptyParagraphs(shown);
  const wanted = blocks(doc);
  const escaping = new Map<NoteNode, Escaping>();

  for (;;) {
    const markdown = codec.serialize(escapeBlocks(doc, escaping, codec));
    const read = blocks(codec.read(markdown));
    const splitLast = read.length > wanted.length;
    const misread = wanted
      .filter(({ key }, index) => read[index]?.key !== key || (splitLast && index === wanted.length - 1))
      .map(({ node }) => node);
    const raised = misread.filter((node) => (escaping.get(node) ?? 0) < 2);
    if (raised.length === 0) return markdown;
    for (const node of raised) escaping.set(node, ((escaping.get(node) ?? 0) + 1) as Escaping);
  }
}

/** A table's rows of cell text as a markdown table, with its first row as the header. */
export function markdownTable(rows: string[][]): string {
  const width = Math.max(...rows.map((row) => row.length));
  const cell = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
  const line = (row: string[]) => `| ${Array.from({ length: width }, (_, column) => cell(row[column] ?? '')).join(' | ')} |`;
  const [header = [], ...body] = rows;
  return [line(header), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...body.map(line)].join('\n');
}

/**
 * A table's or a definition's markdown as the editor keeps it. TipTap's reader of a numbered list strips two spaces
 * from the lines of an item's blocks, which leaves those after a block's first line indented by the rest.
 */
export function markdownSourceText(raw: string): string {
  const [first = '', ...rest] = raw.replace(/\n+$/, '').split('\n');
  const indent = Math.min(...rest.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length));
  if (/^\s/.test(first) || !Number.isFinite(indent) || indent === 0) return [first, ...rest].join('\n');
  return [first, ...rest.map((line) => line.slice(Math.min(indent, line.length - line.trimStart().length)))].join('\n');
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

/** A token of marked's, as TipTap's readers pass them. */
export type MarkdownToken = { type?: string; raw?: string; tokens?: MarkdownToken[] };

// An escaped pipe is part of a cell's text.
const cells = (line: string) => line.replace(/\\\|/g, '').replace(/^\|/, '').replace(/\|$/, '').split('|');
const DELIMITER_CELL = /^[ \t]*:?-+:?[ \t]*$/;

/**
 * A numbered list's item with a table written on its first line read as a `tableSource` token, which holds only the
 * table's markdown. TipTap's reader of a numbered list
 * reads those lines as the item's text: TipTap 3.24's as one paragraph, 3.13's as one of the first line and one of the rest.
 */
export function withTableOnFirstLine(item: MarkdownToken): MarkdownToken {
  const lines = (item.raw ?? '').replace(/^[ \t]*\d{1,9}[.)][ \t]+/, '').split('\n').map((line) => line.trim());
  const [header = '', delimiter = ''] = lines;
  const columns = cells(delimiter);
  if (!header.includes('|') || !columns.every((cell) => DELIMITER_CELL.test(cell)) || cells(header).length !== columns.length) return item;
  let end = 2;
  while (end < lines.length && lines[end]!.includes('|')) end += 1;
  const table = lines.slice(0, end);
  const tokens = item.tokens ?? [];
  let covered = 0;
  let taken = 0;
  while (covered < table.length && (tokens[taken]?.type === 'paragraph' || tokens[taken]?.type === 'text')) {
    const read = (tokens[taken]!.raw ?? '').trim().split('\n').map((line) => line.trim());
    if (read.join('\n') !== table.slice(covered, covered + read.length).join('\n')) return item;
    covered += read.length;
    taken += 1;
  }
  if (covered !== table.length) return item;
  return { ...item, tokens: [{ type: 'tableSource', raw: table.join('\n') }, ...tokens.slice(taken)] };
}
