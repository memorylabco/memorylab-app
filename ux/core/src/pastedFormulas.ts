import { Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';

import { codeIn, formulasIn } from './formulas';

const BLANK_LINES = /(\n(?:[ \t]*\n)+)/;
// Indented lines are code to markdown, and often a formula to whoever copied them.
const FENCE_OR_SPAN = /^ {0,3}[`~]/;

// Where the formulas that take several lines are.
function formulasOverLines(text: string) {
  const code = codeIn(text).filter(([start]) => FENCE_OR_SPAN.test(text.slice(start)));
  let start = 0;
  return text.split(BLANK_LINES).flatMap((paragraph) => {
    const from = start + paragraph.length - paragraph.trimStart().length;
    start += paragraph.length;
    return formulasIn(paragraph.trimStart())
      .map((formula) => ({ from: from + formula.from, to: from + formula.to }))
      .filter((formula) => text.slice(formula.from, formula.to).includes('\n') && !code.some(([at, end]) => at <= formula.from && formula.from < end));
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

/** The editor's props that keep a formula over several lines whole, in a paragraph of its own, when pasted as plain text. */
export const pastedFormulas = {
  clipboardTextParser: read,
  transformPasted: (slice: Slice, { state }: { state: EditorState }, plain: boolean) => {
    if (!plain) return slice;
    const { content, openStart, openEnd } = slice;
    const { $to } = state.selection;
    // Left open where no text follows, so the caret stays at the end of what was pasted.
    const textFollows = $to.parentOffset < $to.parent.content.size;
    return new Slice(content, holdsLines(content.firstChild) ? 0 : openStart, textFollows && holdsLines(content.lastChild) ? 0 : openEnd);
  },
};
