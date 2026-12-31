import { markdownTable, plainText, tableCells, tableLength } from '@memorylab/core';
import { Extension, type Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { canJoin } from '@tiptap/pm/transform';
import { Fragment, Mark, Slice, type Node as ProseMirrorNode, type ResolvedPos, type Schema } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { cellAt } from '../editor/table';
import { withShortcutKey } from '../frame/shortcuts';

export type Range = { from: number; to: number };

/** The text ⌘J was pressed on, and where it is. */
export type Asked = Range & { text: string };

type AskStorage = { onAsk: ((asked: Asked) => void) | null };

declare module '@tiptap/core' {
  interface Storage {
    askSelection: AskStorage;
  }
}

// The range follows every edit, highlighted while its prompt is open.
type AskState = (Range & { shown: boolean }) | null;

const key = new PluginKey<AskState>('askSelection');

// Marks that record how the loaded markdown was written, which text the AI wrote never had.
const SOURCE_MARKS = new Set(['escapedCharacter', 'noteLinkBracket']);

/** Hands ⌘J on a selection to `onAsk`, leaving the key to the browser when nothing is selected. */
export const AskSelection = Extension.create<Record<string, never>, AskStorage>({
  name: 'askSelection',

  addStorage: () => ({ onAsk: null }),

  addProseMirrorPlugins() {
    const { storage } = this;
    return [
      new Plugin<AskState>({
        key,
        state: {
          init: () => null,
          apply(tr, range) {
            const set = tr.getMeta(key) as AskState | undefined;
            if (set !== undefined) return set;
            if (!range || !tr.docChanged) return range;
            const from = tr.mapping.map(range.from, 1);
            return { ...range, from, to: Math.max(from, tr.mapping.map(range.to, -1)) };
          },
        },
        props: {
          decorations(state) {
            const range = key.getState(state);
            if (!range?.shown || range.to <= range.from) return null;
            return DecorationSet.create(state.doc, [Decoration.inline(range.from, range.to, { class: 'ask-selection' })]);
          },
          handleKeyDown(view, event) {
            if (event.isComposing || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'j' || !withShortcutKey(event)) return false;
            // The browser tells the editor of a new selection in a task of its own, which this key can come before.
            view.dom.ownerDocument.dispatchEvent(new Event('selectionchange'));
            const asked = askable(view.state);
            if (!storage.onAsk || !asked) return false;
            storage.onAsk(asked);
            return true;
          },
        },
      }),
    ];
  },
});

/** The selected text ⌘J would ask about, or null where there is none. */
export function askable({ selection, doc }: EditorState): Asked | null {
  if (selection.empty || selection instanceof NodeSelection) return null;
  // Cells selected by dragging are ranges of their own, and `from` and `to` only the last one's.
  const first = Math.min(...selection.ranges.map(({ $from }) => $from.pos));
  const last = Math.max(...selection.ranges.map(({ $to }) => $to.pos));
  const between = TextSelection.between(doc.resolve(first), doc.resolve(last));
  const { from, to } = wholeSources(doc, wholeLinks(doc, between));
  const text = from < to ? textIn(doc, { from, to }) : '';
  return text.trim() ? { from, to, text } : null;
}

/** Asks about the selected text as ⌘J does, where the editor has `AskSelection` and text is selected. */
export function askAboutSelection(editor: Editor): boolean {
  const asked = askable(editor.state);
  const onAsk = editor.storage.askSelection?.onAsk;
  if (!asked || !onAsk) return false;
  onAsk(asked);
  return true;
}

/** Where the asked text now is, after any edits since. */
export const askedRange = (state: EditorState): Range | null => key.getState(state) ?? null;

export const followRange = (editor: Editor, range: Range, shown: boolean) => editor.view.dispatch(editor.state.tr.setMeta(key, { ...range, shown }));

export const stopFollowing = (editor: Editor) => {
  if (!editor.isDestroyed && askedRange(editor.state)) editor.view.dispatch(editor.state.tr.setMeta(key, null));
};

const isTable = (text: string) => tableLength(text.split('\n'), 0) > 0;

// A table, or a link's address or a table that can't be drawn, which a note shows as its markdown. A page keeps a table
// as code.
function isSource({ type, attrs, textContent }: ProseMirrorNode) {
  if (type.schema.nodes.markdownSource) return type.name === 'markdownSource' || type.name === 'table';
  return type.name === 'codeBlock' && attrs.language === 'markdown' && isTable(textContent);
}

// The markdown the AI reads a source as, with a drawn table's text as it is shown.
const sourceText = (source: ProseMirrorNode) =>
  source.type.name === 'table'
    ? markdownTable(Array.from({ length: source.childCount }, (_, row) => Array.from({ length: source.child(row).childCount }, (_, column) => source.child(row).child(column).textContent)))
    : source.textContent;

/** The source a position is in, from its first place for a caret to its last, and where it starts and ends as a block. */
function sourceAt($pos: ResolvedPos) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (!isSource($pos.node(depth))) continue;
    // A drawn table's text is a row, a cell and a paragraph deep.
    const inner = $pos.node(depth).type.name === 'table' ? 3 : 0;
    return { start: $pos.start(depth) + inner, end: $pos.end(depth) - inner, before: $pos.before(depth), after: $pos.after(depth) };
  }
  return null;
}

const inOneCell = (doc: ProseMirrorNode, { from, to }: Range) => cellAt(doc.resolve(from)) !== null && doc.resolve(from).sameParent(doc.resolve(to));

/**
 * The range grown to take in each table it holds part of along with text beside it, and drawn back from one it only
 * reaches the edge of.
 */
function wholeSources(doc: ProseMirrorNode, { from, to }: Range): Range {
  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  if ($from.sameParent($to)) return { from, to };
  const first = sourceAt($from);
  const last = sourceAt($to);
  if (first && last && first.before === last.before) return { from: first.start, to: last.end };
  const start = !first ? from : from < first.end ? first.start : textFrom(doc, first.after, 1);
  const end = !last ? to : to > last.start ? last.end : textFrom(doc, last.before, -1);
  return { from: start, to: Math.max(start, end) };
}

const textFrom = (doc: ProseMirrorNode, pos: number, direction: 1 | -1) => Selection.findFrom(doc.resolve(pos), direction, true)?.from ?? pos;

// The text of the range, with a line for each block, and a blank line beside a table so that it reads as one.
function textIn(doc: ProseMirrorNode, { from, to }: Range): string {
  let text = '';
  let above: ProseMirrorNode | null = null;
  const inCell = inOneCell(doc, { from, to });
  doc.nodesBetween(from, to, (node, pos) => {
    const drawn = !inCell && node.type.name === 'table';
    if (!node.isTextblock && !drawn) return true;
    if (above) text += isSource(above) || isSource(node) ? '\n\n' : '\n';
    if (drawn) text += sourceText(node);
    else text += node.textBetween(Math.max(0, from - pos - 1), Math.min(node.content.size, to - pos - 1));
    above = node;
    return false;
  });
  return text;
}

/** What asking about the range would send now, which changes if a table at its edge has since grown past it. */
export const askedText = (doc: ProseMirrorNode, range: Range) => textIn(doc, wholeSources(doc, range));

const allLinesOf = (answer: string) => answer.replace(/\r\n?/g, '\n').split('\n');
const linesOf = (answer: string) => allLinesOf(answer).filter((line) => line.trim() !== '');

const withoutSourceMarks = (marks: readonly Mark[]) => marks.filter((mark) => !SOURCE_MARKS.has(mark.type.name));

const isBracket = (node: ProseMirrorNode) => node.marks.some((mark) => mark.type.name === 'noteLinkBracket');
const inLink = (node: ProseMirrorNode | null | undefined) =>
  !!node?.isText && node.marks.some((mark) => mark.type.name === 'noteLink' || mark.type.name === 'noteLinkBracket');
const side = (node: ProseMirrorNode | null | undefined) => node?.marks.find((mark) => mark.type.name === 'noteLinkBracket')?.attrs.side;

/** The range grown to take in each note link it holds part of, with both its brackets, which the screen hides. */
export function wholeLinks(doc: ProseMirrorNode, { from, to }: Range): Range {
  let $from = doc.resolve(from);
  while (inLink($from.nodeBefore) && side($from.nodeBefore) !== 'close') $from = doc.resolve($from.pos - $from.nodeBefore!.nodeSize);
  let $to = doc.resolve(to);
  while (inLink($to.nodeAfter) && side($to.nodeAfter) !== 'open') $to = doc.resolve($to.pos + $to.nodeAfter!.nodeSize);
  return { from: $from.pos, to: $to.pos };
}

// The formatting all of the range's text has, which the whole answer takes. A web link is among it only where it goes
// on past the range: one selected whole is a link the answer may leave out.
function sharedMarks(doc: ProseMirrorNode, range: Range): readonly Mark[] {
  if (range.from === range.to) return withoutSourceMarks(doc.resolve(range.from).marks());
  let shared: readonly Mark[] | null = null;
  const inCell = inOneCell(doc, range);
  doc.nodesBetween(range.from, range.to, (node) => {
    if (!inCell && isSource(node)) return false;
    if (!node.isText || isBracket(node)) return;
    const marks = withoutSourceMarks(node.marks).filter((mark) => mark.type.name !== 'noteLink');
    shared = shared ? shared.filter((mark) => mark.isInSet(marks)) : marks;
  });
  const around = [...(doc.resolve(range.from).nodeBefore?.marks ?? []), ...(doc.resolve(range.to).nodeAfter?.marks ?? [])];
  return (shared ?? ([] as readonly Mark[])).filter((mark) => mark.type.name !== 'link' || mark.isInSet(around));
}

type Part = { text: string; marks: readonly Mark[] };

/** Text in the selection with formatting of its own, or a note link, which the answer may hold again. */
type Run = { text: string; parts: Part[]; brackets?: { open: readonly Mark[]; close: readonly Mark[] } };

const isLink = (run: Run) => run.brackets !== undefined || run.parts.some((part) => part.marks.some((mark) => mark.type.name === 'link'));

function runsIn(doc: ProseMirrorNode, range: Range, base: readonly Mark[]): Run[] {
  const runs: Run[] = [];
  let link: { open: readonly Mark[]; parts: Part[] } | null = null;
  let end = -1;
  const inCell = inOneCell(doc, range);
  doc.nodesBetween(range.from, range.to, (node, pos) => {
    // A table's links and formatting go with its cells.
    if (!inCell && isSource(node)) return false;
    if (!node.isText) return;
    const from = Math.max(range.from, pos);
    const to = Math.min(range.to, pos + node.nodeSize);
    const text = node.text!.slice(from - pos, to - pos);
    if (isBracket(node)) {
      if (side(node) === 'open') link = { open: node.marks, parts: [] };
      else if (link?.parts.length) {
        runs.push({ text: link.parts.map((part) => part.text).join(''), parts: link.parts, brackets: { open: link.open, close: node.marks } });
      }
      if (side(node) !== 'open') link = null;
      return;
    }
    const marks = withoutSourceMarks(node.marks);
    if (link && node.marks.some((mark) => mark.type.name === 'noteLink')) {
      link.parts.push({ text, marks });
      return;
    }
    link = null;
    if (Mark.sameSet(marks, base)) return;
    const last = runs.at(-1);
    const [lastPart] = last?.parts ?? [];
    if (last && lastPart && !last.brackets && end === from && Mark.sameSet(lastPart.marks, marks)) {
      last.text += text;
      lastPart.text += text;
    } else runs.push({ text, parts: [{ text, marks }] });
    end = to;
  });
  return runs;
}

type Piece = Part & { placed?: boolean };

const isWordCharacter = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}_]/u.test(character);

// Where the text stands as a whole in the piece, not as part of a longer word.
function indexOf(piece: string, text: string) {
  for (let at = piece.indexOf(text); at >= 0; at = piece.indexOf(text, at + 1)) {
    const cutsBefore = isWordCharacter(text[0]) && isWordCharacter(piece[at - 1]);
    const cutsAfter = isWordCharacter(text.at(-1)) && isWordCharacter(piece[at + text.length]);
    if (!cutsBefore && !cutsAfter) return at;
  }
  return -1;
}

// Puts `made` in place of the first occurrence of `text` in the pieces that nothing has taken.
function place(pieces: Piece[], text: string, made: Part[]): boolean {
  if (!text) return false;
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]!;
    if (piece.placed) continue;
    const at = indexOf(piece.text, text);
    if (at < 0) continue;
    const before = { text: piece.text.slice(0, at), marks: piece.marks };
    const after = { text: piece.text.slice(at + text.length), marks: piece.marks };
    pieces.splice(index, 1, before, ...made.map((part) => ({ ...part, placed: true })), after);
    return true;
  }
  return false;
}

// Brackets the AI wrote around text the selection didn't link stay as written, with nothing put inside them.
function keepWritten(pieces: Piece[]) {
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]!;
    const match = piece.placed ? null : /\[\[[^\]\n]*\]\]/.exec(piece.text);
    if (!match) continue;
    pieces.splice(
      index,
      1,
      { text: piece.text.slice(0, match.index), marks: piece.marks },
      { text: match[0], marks: piece.marks, placed: true },
      { text: piece.text.slice(match.index + match[0].length), marks: piece.marks },
    );
  }
}

/**
 * The answer's lines, with the selection's note links, web links and formatting put back on the text of theirs the
 * answer keeps: the AI reads the selection as plain text and answers in it. Also the links it leaves out.
 */
function carriedOver(state: EditorState, range: Range, lines: string[], base: readonly Mark[], firstIntoCode = false) {
  const pieces = lines.map((line) => [{ text: line, marks: base }] as Piece[]);
  const runs = runsIn(state.doc, range, base);
  const made = ({ parts, brackets }: Run): Part[] =>
    brackets ? [{ text: '[[', marks: brackets.open }, ...parts, { text: ']]', marks: brackets.close }] : parts;
  // The line each run is kept on.
  const kept = new Map<Run, number>();
  const keep = (run: Run, text: string) => {
    const line = pieces.findIndex((answerLine) => place(answerLine, text, made(run)));
    if (line >= 0) kept.set(run, line);
  };
  for (const run of runs) if (run.brackets) keep(run, `[[${run.text}]]`);
  pieces.forEach(keepWritten);
  // The longest first, so a link's text inside a longer one's isn't taken from it.
  for (const run of [...runs].sort((a, b) => b.text.length - a.text.length)) if (!kept.has(run)) keep(run, run.text);
  const lost = (run: Run) => !kept.has(run) || (firstIntoCode && kept.get(run) === 0);
  const nodes = pieces.map((line) => line.filter((piece) => piece.text).map((piece) => state.schema.text(piece.text, piece.marks)));
  return { nodes, leftOut: runs.filter((run) => lost(run) && isLink(run)).map((run) => run.text) };
}

// The answer's first line goes into a code block the range starts in, which holds no links.
function startsInCode(doc: ProseMirrorNode, range: Range) {
  const { parent } = doc.resolve(range.from);
  return !!parent.type.spec.code && !isSource(parent);
}

// A range inside one code block takes the answer as the block's text.
function inCode(doc: ProseMirrorNode, range: Range) {
  const $from = doc.resolve(range.from);
  return !!$from.parent.type.spec.code && $from.sameParent(doc.resolve(range.to));
}

function sourcesIn(doc: ProseMirrorNode, { from, to }: Range): ProseMirrorNode[] {
  const sources: ProseMirrorNode[] = [];
  if (inOneCell(doc, { from, to })) return sources;
  doc.nodesBetween(from, to, (node) => {
    if (isSource(node)) sources.push(node);
  });
  return sources;
}

// A link's address. Every other source is a table, in one of the ways markdown lets it be written.
const isAddress = (source: string) => /^\[[^\]]+\]:/.test(source);
const sameCells = (a: string[][], b: string[][]) => JSON.stringify(a) === JSON.stringify(b);

type Block = { source: ProseMirrorNode } | { line: string };

/**
 * The answer's lines, with the tables among them as blocks. One that the selection holds goes back as it was written,
 * and one the AI changed as the AI wrote it. Also the selection's tables and links' addresses that the answer leaves out.
 */
function blocksOf(state: EditorState, range: Range, answer: string): { blocks: Block[]; leftOut: string[]; lostLinks: string[] } {
  // A cell holds one line.
  if (inOneCell(state.doc, range)) return { blocks: [{ line: linesOf(answer).map((line) => line.trim()).join(' ') }], leftOut: [], lostLinks: [] };
  const lines = allLinesOf(answer);
  const left = sourcesIn(state.doc, range);
  const take = (matches: (text: string) => boolean) => {
    const at = left.findIndex((source) => matches(sourceText(source)));
    return at < 0 ? undefined : left.splice(at, 1)[0];
  };
  const blocks: (Block | { changed: string })[] = [];
  const repeats = (source: string, at: number) => {
    const written = source.split('\n');
    const length = isAddress(source) ? written.length : Math.max(written.length, tableLength(lines, at));
    return length === written.length && written.every((line, below) => line.trim() === lines[at + below]?.trim());
  };
  for (let at = 0; at < lines.length; ) {
    if (!lines[at]!.trim()) {
      at += 1;
      continue;
    }
    const repeated = take((source) => repeats(source, at));
    if (repeated) {
      blocks.push({ source: repeated });
      at += sourceText(repeated).split('\n').length;
      continue;
    }
    const length = tableLength(lines, at);
    if (length) {
      const text = lines.slice(at, at + length).map((line) => line.trim()).join('\n');
      const cells = tableCells(text);
      const kept = take((source) => !isAddress(source) && sameCells(tableCells(source), cells));
      blocks.push(kept ? { source: kept } : { changed: text });
      at += length;
      continue;
    }
    blocks.push({ line: lines[at]! });
    at += 1;
  }
  // The rest are the selection's own with something rewritten, first those with the same header.
  const originals = new Map<object, ProseMirrorNode | undefined>();
  const rewritten = blocks.flatMap((block) => ('changed' in block ? [block] : []));
  const headerOf = (table: string) => tableCells(table).slice(0, 1);
  for (const block of rewritten) originals.set(block, take((source) => !isAddress(source) && sameCells(headerOf(source), headerOf(block.changed))));
  for (const block of rewritten) if (!originals.get(block)) originals.set(block, take((source) => !isAddress(source)));
  const lostLinks: string[] = [];
  const written = blocks.map((block): Block => {
    if (!('changed' in block)) return block;
    const { table, lostLinks: lost } = tableOf(state.schema, block.changed, originals.get(block));
    lostLinks.push(...lost);
    return { source: table };
  });
  return { blocks: written, leftOut: left.map(sourceText), lostLinks };
}

type Align = 'left' | 'center' | 'right' | null;

function alignOf(cell: string): Align {
  const [left, right] = [cell.startsWith(':'), cell.endsWith(':')];
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
}

const linksIn = (content: Fragment) =>
  content.content.filter((node) => node.marks.some((mark) => mark.type.name === 'link' || mark.type.name === 'noteLink')).map((node) => node.text ?? '');

/**
 * Which of `before` each of `after` is, by which are most alike, and the nearest in place of those. One like none of
 * them is the one in its own place, where `inPlace` says nothing was added or taken away.
 */
function matched<A, B>(after: A[], before: B[], alike: (a: A, b: B) => number, inPlace: boolean): (number | undefined)[] {
  const pairs = after.flatMap((a, at) => before.map((b, from) => ({ at, from, like: alike(a, b) })));
  pairs.sort((a, b) => b.like - a.like || Math.abs(a.at - a.from) - Math.abs(b.at - b.from) || a.at - b.at);
  const found: (number | undefined)[] = after.map(() => undefined);
  const used = new Set<number>();
  for (const { at, from, like } of pairs) {
    if (found[at] !== undefined || used.has(from) || !(like > 0 || (inPlace && at === from))) continue;
    found[at] = from;
    used.add(from);
  }
  return found;
}

/**
 * A table as the AI wrote it over `original`: a cell whose text it kept keeps its formatting and links, and a column its
 * alignment. Also the links in the cells it didn't keep.
 */
function tableOf(schema: Schema, markdown: string, original: ProseMirrorNode | undefined): { table: ProseMirrorNode; lostLinks: string[] } {
  const { table, tableRow, tableHeader, tableCell, paragraph, codeBlock } = schema.nodes;
  if (!table) return { table: codeBlock!.create({ language: 'markdown' }, schema.text(markdown)), lostLinks: [] };
  const lines = original?.type === table ? original.content.content.map((row) => row.content.content.map((cell) => cell.firstChild!)) : [];
  const headers = original?.type === table ? original.firstChild!.content.content : [];
  const rows = tableCells(markdown);
  const width = Math.max(...rows.map((row) => row.length));
  const written = rows.map((row) => Array.from({ length: width }, (_, column) => row[column] ?? ''));
  const columns = matched(written[0]!, headers.map((cell) => cell.textContent), (a, b) => (a === b ? 1 : 0), headers.length === width);
  // A row goes with the one that has the most of its cells, so rows moved or left out keep their own links.
  const inCommon = (row: string[], line: ProseMirrorNode[]) => row.filter((text, column) => text && line[columns[column] ?? -1]?.textContent === text).length;
  const places = matched(written, lines, inCommon, false);
  const unused = new Set(lines.flat());
  const taken = written.map((row, at) =>
    row.map((text, column) => {
      const line = lines[places[at] ?? -1]?.[columns[column] ?? -1];
      return line?.textContent === text && unused.delete(line) ? line.content : null;
    }),
  );
  // A cell that moved keeps its own only where no other has its text.
  written.forEach((row, at) =>
    row.forEach((text, column) => {
      if (!text || taken[at]![column]) return;
      const same = [...unused].filter((line) => line.textContent === text);
      if (same.length === 1 && unused.delete(same[0]!)) taken[at]![column] = same[0]!.content;
    }),
  );
  const delimiters = markdown.split('\n')[1]!.replace(/^\s*\||\|\s*$/g, '').split('|');
  const aligned = written[0]!.map((_, column) => {
    const same = headers[columns[column] ?? -1];
    return alignOf(delimiters[column]?.trim() ?? '') ?? (same?.attrs.align as Align | undefined) ?? null;
  });
  return {
    table: table.create(
      null,
      written.map((row, at) =>
        tableRow!.create(
          null,
          row.map((text, column) =>
            (at === 0 ? tableHeader! : tableCell!).create({ align: aligned[column] }, paragraph!.create(null, taken[at]![column] ?? (text ? schema.text(text) : null))),
          ),
        ),
      ),
    ),
    lostLinks: [...unused].flatMap((line) => linksIn(line.content)),
  };
}

/** What the answer leaves out of the range: the text of each link, each table's header, and the address of each link. */
export type LeftOut = { links: string[]; tables: string[][]; addresses: string[] };

const leftOutOf = (links: string[], sources: string[]): LeftOut => ({
  links,
  tables: sources.filter((source) => !isAddress(source)).map((table) => tableCells(table)[0]!.map((cell) => plainText(cell).trim()).filter(Boolean)),
  addresses: sources.filter(isAddress),
});

/** What the answer leaves out, as `applyAnswer` would put the answer in. */
export function leftOut(state: EditorState, range: Range, answer: string, shape: Shape = 'text'): LeftOut {
  const { doc } = state;
  if (shape === 'list') {
    return leftOutOf(
      carriedOver(state, range, listItems(answer), []).leftOut,
      sourcesIn(doc, range).map(sourceText),
    );
  }
  if (inCode(doc, range)) return leftOutOf([], []);
  const { blocks, leftOut: sources, lostLinks } = blocksOf(state, range, answer);
  const { leftOut: links } = carriedOver(state, range, linesIn(blocks), sharedMarks(doc, range), startsInCode(doc, range));
  return leftOutOf([...links, ...lostLinks], sources);
}

const linesIn = (blocks: Block[]) => blocks.flatMap((block) => ('line' in block ? [block.line] : []));

// The blocks as nodes, with each line a paragraph.
function nodesOf(state: EditorState, range: Range, blocks: Block[], base: readonly Mark[], firstIntoCode = false): ProseMirrorNode[] {
  const { nodes: lines } = carriedOver(state, range, linesIn(blocks), base, firstIntoCode);
  let line = 0;
  return blocks.map((block) => ('source' in block ? block.source : state.schema.nodes.paragraph!.create(null, lines[line++])));
}

// A marker the AI may start each line of a list with.
const LIST_MARKER = /^\s*(?:[-*+•]|\d{1,9}[.)])\s+/;

/** The answer's lines as list items, without the markers the AI wrote. */
export const listItems = (answer: string) =>
  linesOf(answer)
    .map((line) => line.replace(LIST_MARKER, '').trim())
    .filter(Boolean);

const bulletList = (state: EditorState, range: Range, answer: string) =>
  state.schema.nodes.bulletList!.create(
    null,
    carriedOver(state, range, listItems(answer), []).nodes.map((item) =>
      state.schema.nodes.listItem!.create(null, state.schema.nodes.paragraph!.create(null, item)),
    ),
  );

/**
 * The answer as content typed over the range would be: one line as text, several as paragraphs. A table is a block of
 * its own, and takes the place of a whole block it is put over the start or the end of.
 */
function answerOver(state: EditorState, range: Range, answer: string): { slice: Slice; spot: Range } {
  const { schema, doc } = state;
  if (inCode(doc, range)) return { slice: new Slice(Fragment.from(schema.text(answer.replace(/\r\n?/g, '\n'))), 0, 0), spot: range };
  const nodes = nodesOf(state, range, blocksOf(state, range, answer).blocks, sharedMarks(doc, range), startsInCode(doc, range));
  const $from = doc.resolve(range.from);
  const $to = doc.resolve(range.to);
  const [first] = nodes;
  const last = nodes.at(-1);
  const tableFirst = !!first && isSource(first);
  const tableLast = !!last && isSource(last);
  const inCell = inOneCell(doc, range);
  const over = inCell ? null : sourceAt($from);
  const under = inCell ? null : sourceAt($to);
  const before = over?.before ?? (tableFirst && $from.parentOffset === 0 ? $from.before() : null);
  const after = under?.after ?? (tableLast && $to.parentOffset === $to.parent.content.size ? $to.after() : null);
  const spot = { from: before ?? range.from, to: after ?? range.to };
  if (nodes.length === 1 && !tableFirst && before === null && after === null) return { slice: new Slice(first!.content, 0, 0), spot };
  return { slice: new Slice(Fragment.from(nodes), before !== null || tableFirst ? 0 : 1, after !== null || tableLast ? 0 : 1), spot };
}

/**
 * Where a list goes in over the range: from before each block the range starts at the start of, and to after each it
 * ends at the end of, so no empty block or bare list item is left around it.
 */
function listPlace({ doc }: EditorState, range: Range): Range {
  let $from = doc.resolve(range.from);
  let $to = doc.resolve(range.to);
  while ($from.depth > 0 && $from.parentOffset === 0) $from = doc.resolve($from.before());
  while ($to.depth > 0 && $to.parentOffset === $to.parent.content.size) $to = doc.resolve($to.after());
  return { from: $from.pos, to: $to.pos };
}

// Joins the list put in at `from` with a bulleted list it now touches on either side, as one list.
function joinLists(tr: Transaction, from: number, list: ProseMirrorNode) {
  for (const pos of [from + list.nodeSize, from]) {
    const $pos = tr.doc.resolve(pos);
    if ($pos.nodeBefore?.type === list.type && $pos.nodeAfter?.type === list.type && canJoin(tr.doc, pos)) tr.join(pos);
  }
}

export type Placement = 'replace' | 'below';

/** How the answer goes in: as text, or as a bulleted list of its lines. */
export type Shape = 'text' | 'list';

/**
 * Puts the answer over the range, or in paragraphs after the block it ends in, as one edit of its own: it saves and
 * undoes as typing does. `undo` takes the edit back while what it wrote is unchanged, until `forget` is called.
 */
export function applyAnswer(
  editor: Editor,
  range: Range,
  answer: string,
  placement: Placement,
  shape: Shape = 'text',
): { undo: () => void; forget: () => void } {
  const { state } = editor;
  // A table's cell has no room for a list.
  const asLine = shape === 'list' && placement === 'replace' && inOneCell(state.doc, range);
  const list = shape === 'list' && !asLine ? bulletList(state, range, answer) : null;
  const over = placement === 'replace' && !list ? answerOver(state, range, asLine ? listItems(answer).join(', ') : answer) : null;
  const spot = over?.spot ?? (list && placement === 'replace' ? listPlace(state, range) : range);
  const before = placement === 'replace' ? state.doc.slice(spot.from, spot.to) : Slice.empty;
  let tr: Transaction;
  let at: Range;
  if (placement === 'replace') {
    tr = state.tr.replace(spot.from, spot.to, over?.slice ?? new Slice(Fragment.from(list), 0, 0));
    at = { from: tr.mapping.map(spot.from, -1), to: tr.mapping.map(spot.to, 1) };
    if (list) {
      const joined = tr.steps.length;
      joinLists(tr, at.from, list);
      at = { from: tr.mapping.slice(joined).map(at.from, -1), to: tr.mapping.slice(joined).map(at.to, 1) };
    }
  } else {
    const $to = state.doc.resolve(range.to);
    const after = sourceAt($to)?.after ?? $to.after($to.depth);
    const added = Fragment.from(list ?? nodesOf(state, range, blocksOf(state, range, answer).blocks, []));
    tr = state.tr.insert(after, added);
    at = { from: after, to: after + added.size };
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(at.to), -1)).setMeta(key, null).scrollIntoView();
  editor.view.dispatch(closeHistory(tr));
  // Typing straight after is a step of its own too.
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.view.focus();

  const written = editor.state.doc.slice(at.from, at.to);
  let follow: Range | null = at;
  const track = ({ transaction }: { transaction: Transaction }) => {
    if (!follow || !transaction.docChanged) return;
    follow = { from: transaction.mapping.map(follow.from, 1), to: transaction.mapping.map(follow.to, -1) };
  };
  editor.on('transaction', track);
  const forget = () => {
    editor.off('transaction', track);
    follow = null;
  };
  const undo = () => {
    const range = follow;
    forget();
    if (!range || editor.isDestroyed || !editor.isEditable || !editor.state.doc.slice(range.from, range.to).eq(written)) return;
    const back = editor.state.tr.replace(range.from, range.to, before);
    editor.view.dispatch(closeHistory(back.setSelection(TextSelection.near(back.doc.resolve(range.from + before.size), -1))));
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor.view.focus();
  };
  return { undo, forget };
}
