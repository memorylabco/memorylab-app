import { Fragment, Slice, type MarkType, type Node as ProseMirrorNode, type ResolvedPos } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { AddMarkStep, type Mappable } from 'prosemirror-transform';

import { codeIn, formulasIn } from './formulas';
import { formulasInContent, type NoteNode } from './noteMarkdown';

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

const holdsLines = (node: ProseMirrorNode | null) => node?.type.name === 'paragraph' && node.textContent.includes('\n');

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
    const block = $from.parent;
    if (!holdsLines(block)) continue;
    const start = $from.start();
    const unlinked = block.copy(Fragment.from(block.content.content.map((node) => node.mark(link.removeFromSet(node.marks)))));
    const inFormula = formulasInContent((unlinked.toJSON() as NoteNode).content).some(
      ({ from, to }) => start + from <= made.from && made.to <= start + to && unlinked.textBetween(from, to, '', ' ').includes('\n'),
    );
    if (inFormula) tr.removeMark(made.from, made.to, link);
  }
  return tr.docChanged ? tr.setMeta('preventAutolink', true) : null;
}

/** An editor plugin that keeps a formula over several lines whole, in a paragraph of its own, when pasted as plain text. */
export const pastedFormulas = {
  props: {
    clipboardTextParser: read,
    transformPasted: (slice: Slice, { state }: { state: EditorState }, plain: boolean) => {
      if (!plain) return slice;
      const { content, openStart, openEnd } = slice;
      const { $to } = state.selection;
      // Left open where no text follows, so the caret stays at the end of what was pasted.
      const textFollows = $to.parentOffset < $to.parent.content.size;
      return new Slice(content, holdsLines(content.firstChild) ? 0 : openStart, textFollows && holdsLines(content.lastChild) ? 0 : openEnd);
    },
  },
  appendTransaction: (transactions: readonly Transaction[], _before: EditorState, state: EditorState) => withoutLinksInFormulas(transactions, state),
};
