import type { Editor } from '@tiptap/core';

import { cellAt } from '../../editor/table';
import { sourceText, wholeSources } from '../../writingAssist/askSelection';

// Blocks and line breaks each start a new line, and a table is markdown with a blank line around it.
function textBetween({ state: { doc } }: Editor, from: number, to: number): string {
  if (cellAt(doc.resolve(from)) && doc.resolve(from).sameParent(doc.resolve(to))) return doc.textBetween(from, to, '\n', '\n');
  const parts: string[] = [];
  let start = from;
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name !== 'table') return !node.isTextblock;
    parts.push(doc.textBetween(start, Math.max(start, pos), '\n', '\n'), sourceText(node));
    start = pos + node.nodeSize;
    return false;
  });
  if (!parts.length) return doc.textBetween(from, to, '\n', '\n');
  if (start < to) parts.push(doc.textBetween(start, to, '\n', '\n'));
  return parts.map((part) => part.trim()).filter(Boolean).join('\n\n');
}

/** The text selected in the page, without its formatting, and with the whole of a table more than one cell is selected in. */
export function selectedText(editor: Editor) {
  // Cells selected by dragging are ranges of their own.
  const { ranges } = editor.state.selection;
  const { from, to } = wholeSources(editor.state.doc, {
    from: Math.min(...ranges.map(({ $from }) => $from.pos)),
    to: Math.max(...ranges.map(({ $to }) => $to.pos)),
  });
  return textBetween(editor, from, to).trim();
}

/** The page's text, without its formatting. */
export const wholeText = (editor: Editor) => textBetween(editor, 0, editor.state.doc.content.size).trim();
