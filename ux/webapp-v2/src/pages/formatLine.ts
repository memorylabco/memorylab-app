import { Fragment, type Node } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

export type LineFormat = { heading: 1 | 2 | 3 } | 'bulletList' | 'orderedList' | 'codeBlock';

/**
 * Empties the line the caret is on and gives it the format. In a list only that line changes: the list is split around
 * it, and the lines under it stay below it.
 */
export function formatLine({ tr, schema, selection: { $from } }: EditorState, format: LineFormat): Transaction {
  const { nodes } = schema;
  const empty = nodes.paragraph!.create();
  const isList = format === 'bulletList' || format === 'orderedList';
  const inList = (item: Node) => nodes[format as string]!.create(null, item);
  const block = () => (typeof format === 'object' ? nodes.heading!.create({ level: format.heading }) : nodes.codeBlock!.create());
  // The caret goes into the block itself, or into the paragraph of the list's item.
  const inside = isList ? 3 : 1;

  const depth = $from.depth - 1;
  const item = $from.node(depth);
  let at: number;
  if (item.type.name === 'listItem' && $from.index(depth) === 0) {
    const list = $from.node(depth - 1);
    if (list.type.name === format) return tr.delete($from.start(), $from.end());
    const line = $from.index(depth - 1);
    const from = $from.before(depth - 1);
    const items = Array.from({ length: list.childCount }, (_, i) => list.child(i));
    const above = line > 0 ? [list.copy(Fragment.from(items.slice(0, line)))] : [];
    const attrs = list.type.name === 'orderedList' ? { ...list.attrs, start: list.attrs.start + line } : list.attrs;
    const below = line < items.length - 1 ? [list.type.create(attrs, items.slice(line + 1))] : [];
    const middle = isList ? [inList(item.copy(item.content.replaceChild(0, empty)))] : [block(), ...item.content.content.slice(1)];
    at = from + (above[0]?.nodeSize ?? 0);
    tr.replaceWith(from, from + list.nodeSize, [...above, ...middle, ...below]);
  } else {
    at = $from.before();
    tr.replaceWith(at, $from.after(), isList ? inList(nodes.listItem!.create(null, empty)) : block());
  }
  tr.setSelection(TextSelection.create(tr.doc, at + inside));

  if (isList) {
    const joins = (pos: number) => {
      const { nodeBefore, nodeAfter } = tr.doc.resolve(pos);
      if (nodeBefore?.type.name === format && nodeAfter?.type.name === format) tr.join(pos);
    };
    joins(at + tr.doc.nodeAt(at)!.nodeSize);
    joins(at);
  }
  return tr;
}
