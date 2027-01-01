import { Fragment, Slice, type MarkType, type Node as ProseMirrorNode, type ResolvedPos } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { AddMarkStep, type Mappable } from 'prosemirror-transform';

import { codeIn, formulasIn } from './formulas';
import { formulasInContent, NOT_TEXT, type NoteNode } from './noteMarkdown';

const BLANK_LINES = /(\n(?:[ \t]*\n)+)/;
const FENCE = /^ {0,3}(?:`{3}|~{3})/;

// Where the formulas that take several lines are.
function formulasOverLines(text: string) {
  // Indented lines are code to markdown, and often a formula to whoever copied them, so only fenced code is left out.
  const readable = codeIn(text)
    .filter(([from]) => FENCE.test(text.slice(from)))
    .reduce((all, [from, to]) => all.slice(0, from) + all.slice(from, to).replace(/[^\n]/g, ' ') + all.slice(to), text);
  let start = 0;
  return readable.split(BLANK_LINES).flatMap((paragraph) => {
    const from = start + paragraph.length - paragraph.trimStart().length;
    start += paragraph.length;
    return formulasIn(paragraph.trimStart())
      .map((formula) => ({ from: from + formula.from, to: from + formula.to }))
      .filter((formula) => text.slice(formula.from, formula.to).includes('\n'));
  });
}

// Each line as a paragraph, and each formula over several lines in one. Null leaves the text to be read as any other.
function read(pasted: string, $context: ResolvedPos): Slice | null {
  const text = pasted.replace(/\r\n?/g, '\n');
  const formulas = formulasOverLines(text);
  if (!formulas.length) return null;
  // No other carriage return is left in the text, so one marks the end of a formula's line.
  const marked = formulas.reduce((all, { from, to }) => all.slice(0, from) + all.slice(from, to).replace(/\n/g, '\r') + all.slice(to), text);
  const { schema } = $context.doc.type;
  const paragraphs = marked.split(/\n+/).map((line) => {
    const content = line.includes('\r') ? schema.text(line.trim().replace(/\r/g, '\n')) : line ? schema.text(line, $context.marks()) : null;
    return schema.nodes.paragraph!.create(null, content);
  });
  return new Slice(Fragment.from(paragraphs), 1, 1);
}

const markOf = (node: ProseMirrorNode, name: string) => node.marks.find((mark) => mark.type.name === name);

const withoutScheme = (address: string) => address.replace(/^(?:https?:\/\/|mailto:)/i, '').replace(/\/$/, '');

// A link an editor or a page made of an address, not one a person put on words of their own.
const isLinkedAddress = (node: ProseMirrorNode) => {
  const link = markOf(node, 'link');
  return !!link && withoutScheme(String(link.attrs.href)) === withoutScheme(node.textContent);
};

// As long as the node is, so places in the text are places in the paragraph.
function readable(node: ProseMirrorNode): string {
  if (node.type.name === 'hardBreak') return '\n';
  const isOther = !node.isText || ['escapedCharacter', 'noteLink', 'noteLinkBracket'].some((name) => markOf(node, name));
  if (isOther || (markOf(node, 'link') && !isLinkedAddress(node))) return NOT_TEXT.repeat(node.nodeSize);
  return node.text!.replace(/\u00a0/g, ' ');
}

// A paragraph cut from a longer one, without the line breaks it was cut at.
function withoutOuterBreaks(paragraph: ProseMirrorNode): ProseMirrorNode {
  const { content } = paragraph;
  if (content.firstChild?.type.name === 'hardBreak') return withoutOuterBreaks(paragraph.cut(1));
  return content.lastChild?.type.name === 'hardBreak' ? withoutOuterBreaks(paragraph.cut(0, content.size - 1)) : paragraph;
}

// Puts each formula over several of the paragraphs, or over line breaks in one or in a heading, in a paragraph of its own.
function joined(paragraphs: ProseMirrorNode[]): ProseMirrorNode[] {
  const text = paragraphs.map((paragraph) => paragraph.content.content.map(readable).join('')).join('\n');
  const formulas = formulasOverLines(text).filter(({ from, to }) => !text.slice(from, to).includes(NOT_TEXT));
  if (!formulas.length) return paragraphs;

  const cut = (from: number, to: number) => {
    let start = 0;
    return paragraphs.flatMap((paragraph) => {
      const at = start;
      const end = at + paragraph.content.size;
      start = end + 1;
      if (from > to || at > to || end < from) return [];
      return at >= from && end <= to ? [paragraph] : [paragraph.cut(Math.max(from - at, 0), Math.min(to, end) - at)];
    });
  };
  const whole = new Set(paragraphs);
  const between = (from: number, to: number) =>
    cut(from, to).flatMap((piece) => {
      if (whole.has(piece)) return [piece];
      const trimmed = withoutOuterBreaks(piece);
      return trimmed.content.size ? [trimmed] : [];
    });
  const inline = (from: number, to: number) => cut(from, to).flatMap((piece) => piece.content.content);

  const { schema } = paragraphs[0]!.type;
  const result: ProseMirrorNode[] = [];
  let after = 0;
  for (let first = 0; first < formulas.length; ) {
    const lineStart = text.lastIndexOf('\n', formulas[first]!.from - 1) + 1;
    const from = lineStart + text.slice(lineStart).search(/\S/);
    const content: ProseMirrorNode[] = [];
    let at = from;
    let lineEnd = 0;
    do {
      const formula = formulas[first]!;
      content.push(...inline(at, formula.from), schema.text(text.slice(formula.from, formula.to)));
      at = formula.to;
      const end = text.indexOf('\n', at);
      lineEnd = end < 0 ? text.length : end;
      first += 1;
    } while (first < formulas.length && formulas[first]!.from < lineEnd);
    content.push(...inline(at, at + text.slice(at, lineEnd).trimEnd().length));
    result.push(...between(after, lineStart - 1), schema.nodes.paragraph!.create(null, content));
    after = lineEnd + 1;
  }
  return [...result, ...between(after, text.length)];
}

const unlinked = (node: ProseMirrorNode) =>
  isLinkedAddress(node) ? node.mark(node.marks.filter(({ type }) => type.name !== 'link' && type.name !== 'underline')) : node;

// Where the formulas in a block are, were no address in it a link.
const formulasUnlinked = (block: ProseMirrorNode) =>
  formulasInContent((block.copy(Fragment.from(block.content.content.map(unlinked))).toJSON() as NoteNode).content);

function withAddressesInFormulasUnlinked(block: ProseMirrorNode): ProseMirrorNode {
  if (!block.content.content.some(isLinkedAddress)) return block;
  const formulas = formulasUnlinked(block);
  const nodes: ProseMirrorNode[] = [];
  block.forEach((node, at) => {
    nodes.push(formulas.some(({ from, to }) => from <= at && at < to) ? unlinked(node) : node);
  });
  return block.copy(Fragment.from(nodes));
}

// Content copied with formatting, with each formula in it in one piece.
function withFormulasWhole(content: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = [];
  let paragraphs: ProseMirrorNode[] = [];
  const endRun = () => {
    nodes.push(...joined(paragraphs).map(withAddressesInFormulasUnlinked));
    paragraphs = [];
  };
  content.forEach((node) => {
    if (node.type.name === 'paragraph') return void paragraphs.push(node);
    endRun();
    if (node.type.name === 'heading') nodes.push(...joined([node]).map(withAddressesInFormulasUnlinked));
    else nodes.push(node.isLeaf || node.isTextblock ? node : node.copy(withFormulasWhole(node.content)));
  });
  endRun();
  return Fragment.from(nodes);
}

function formatted({ content, openStart, openEnd }: Slice): Slice {
  if (!content.firstChild?.isInline) return new Slice(withFormulasWhole(content), openStart, openEnd);
  // Lines with no block around them come as text and line breaks alone.
  const paragraph = content.firstChild.type.schema.nodes.paragraph!.create(null, content);
  return new Slice(withFormulasWhole(Fragment.from(paragraph)), 1, 1);
}

const holdsFormulaOverLines = (node: ProseMirrorNode) => node.type.name === 'paragraph' && formulasOverLines(node.textContent).length > 0;

// How far a side of what is pasted stays open to the text beside it, which a formula over several lines isn't.
function openTo(content: Fragment, open: number, side: 'firstChild' | 'lastChild'): number {
  let node = content[side];
  for (let depth = 0; node && depth < open; depth += 1, node = node[side]) if (holdsFormulaOverLines(node)) return depth;
  return open;
}

const isPasted = (transaction: Transaction) => {
  const root = (transaction.getMeta('appendedTransaction') as Transaction | undefined) ?? transaction;
  return ['paste', 'drop'].includes(root.getMeta('uiEvent') as string);
};

// Where the editor made links of what it took for addresses in text just pasted.
function linksMade(transactions: readonly Transaction[], link: MarkType) {
  let made: { from: number; to: number }[] = [];
  for (const transaction of transactions) {
    const through = ({ from, to }: { from: number; to: number }, map: Mappable) => ({ from: map.map(from, 1), to: map.map(to, -1) });
    made = made.map((range) => through(range, transaction.mapping));
    if (!isPasted(transaction)) continue;
    transaction.steps.forEach((step, at) => {
      if (step instanceof AddMarkStep && step.mark.type === link) made.push(through(step, transaction.mapping.slice(at + 1)));
    });
  }
  return made.filter(({ from, to }) => from < to);
}

// A link made of a part of a formula that reads as an address, such as `a.in`, would cut the formula in two.
function withoutLinksInFormulas(transactions: readonly Transaction[], { doc, schema, tr }: EditorState): Transaction | null {
  const { link } = schema.marks;
  if (!link) return null;
  for (const made of linksMade(transactions, link)) {
    const $from = doc.resolve(made.from);
    const at = $from.parentOffset;
    // What reads as an address can run on past the formula's end.
    if (formulasUnlinked($from.parent).some(({ from, to }) => from <= at && at < to)) tr.removeMark(made.from, made.to, link);
  }
  return tr.docChanged ? tr.setMeta('preventAutolink', true) : null;
}

/**
 * An editor plugin that keeps a pasted formula whole: one over several lines in a paragraph of its own, and no link in
 * one made of what reads as an address.
 */
export const pastedFormulas = {
  props: {
    clipboardTextParser: read,
    transformPasted: (pasted: Slice, { state }: { state: EditorState }, plain: boolean) => {
      const { content, openStart, openEnd } = plain ? pasted : formatted(pasted);
      const { $to } = state.selection;
      // Left open where no text follows, so the caret stays at the end of what was pasted.
      const textFollows = $to.parentOffset < $to.parent.content.size;
      return new Slice(content, openTo(content, openStart, 'firstChild'), textFollows ? openTo(content, openEnd, 'lastChild') : openEnd);
    },
  },
  appendTransaction: (transactions: readonly Transaction[], _before: EditorState, state: EditorState) => withoutLinksInFormulas(transactions, state),
};
