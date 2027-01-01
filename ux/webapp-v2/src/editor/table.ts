import { canDrawTable, markdownSourceText, tableGrid, writeTable, type PastedTable } from '@memorylab/core';
import { cellAt } from '@memorylab/core/rewrite';
import { Extension, Node, type Editor, type JSONContent, type MarkdownToken } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { DOMParser, Fragment, Slice, type NodeType, type Node as ProseMirrorNode, type ResolvedPos, type Schema } from '@tiptap/pm/model';
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { CellSelection } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';

import type { TableCommand } from './tableTools';

type Align = 'left' | 'center' | 'right' | null;
type Cell = { tokens?: MarkdownToken[] };

const text = (node: JSONContent, helpers: { renderChildren: (nodes: JSONContent[]) => string }) => helpers.renderChildren(node.content?.[0]?.content ?? []);

// The text of blocks as one line, with its formatting.
function lineOf(content: Fragment): Fragment {
  const line: ProseMirrorNode[] = [];
  content.descendants((node) => {
    const { schema } = node.type;
    if ((node.isTextblock && line.length) || node.type.name === 'hardBreak') line.push(schema.text(' '));
    else if (node.isText) line.push(schema.text(node.text!.replace(/\s*\n\s*/g, ' '), node.marks));
    return true;
  });
  return Fragment.from(line);
}

function pastedRows(table: HTMLElement, schema: Schema): Fragment {
  const { tableRow, tableHeader, tableCell, paragraph } = schema.nodes;
  const grid = tableGrid(table as unknown as PastedTable);
  // A web page or a document sets it on cells nobody aligned.
  const ours = table.parentElement?.className === 'note-table';
  const aligns = grid[0]?.map((cell) => (ours && (cell as unknown as HTMLElement | undefined)?.style.textAlign) || null) ?? [];
  const rows = grid.map((row, at) =>
    tableRow!.create(
      null,
      row.map((cell, column) => (at === 0 ? tableHeader! : tableCell!).create({ align: aligns[column] ?? null }, paragraph!.create(null, cell && lineOf(DOMParser.fromSchema(schema).parseSlice(cell as unknown as HTMLElement).content)))),
    ),
  );
  return Fragment.from(rows);
}

/**
 * A markdown table drawn as one, with one line of text in each cell. `source` is the markdown it was read from, which is
 * saved again while the table still says the same.
 */
export const Table = Node.create({
  name: 'table',
  group: 'block',
  content: 'tableRow+',
  isolating: true,
  extendNodeSchema: ({ name }) => ({ tableRole: { table: 'table', tableRow: 'row', tableHeader: 'header_cell', tableCell: 'cell' }[name as string] }),
  addAttributes: () => ({ source: { default: null, rendered: false } }),
  addExtensions: () => [TableRow, TableHeader, TableCell, TableKeys],
  parseHTML: () => [{ tag: 'table', getContent: (table, schema) => pastedRows(table as HTMLElement, schema) }],
  renderHTML: () => ['div', { class: 'note-table' }, ['table', ['tbody', 0]]],

  markdownTokenName: 'table',
  parseMarkdown: (token, helpers) => {
    const source = markdownSourceText(token.raw ?? '');
    if (!canDrawTable(source)) return helpers.createNode('markdownSource', {}, [helpers.createTextNode(source)]);
    const align = (token.align as Align[] | undefined) ?? [];
    const row = (cells: Cell[], type: string) =>
      helpers.createNode(
        'tableRow',
        {},
        cells.map((cell, column) =>
          helpers.createNode(type, { align: align[column] ?? null }, [helpers.createNode('paragraph', {}, helpers.parseInline(cell.tokens ?? []))]),
        ),
      );
    return helpers.createNode('table', { source }, [
      row(token.header as Cell[], 'tableHeader'),
      ...(token.rows as Cell[][]).map((cells) => row(cells, 'tableCell')),
    ]);
  },
  renderMarkdown: (node, helpers) =>
    node.attrs?.asRead
      ? (node.attrs.source as string)
      : writeTable((node.content ?? []).map((row) => (row.content ?? []).map((cell) => ({ text: text(cell, helpers), align: (cell.attrs?.align as Align) ?? null })))),
});

const TableRow = Node.create({
  name: 'tableRow',
  content: '(tableHeader | tableCell)+',
  parseHTML: () => [{ tag: 'tr' }],
  renderHTML: () => ['tr', 0],
});

// ProseMirror's table tools read a cell's spans, which a markdown table never has.
const cell = (name: 'tableHeader' | 'tableCell', tag: 'th' | 'td') =>
  Node.create({
    name,
    content: 'paragraph',
    isolating: true,
    addAttributes: () => ({
      align: {
        default: null,
        parseHTML: (element) => element.style.textAlign || null,
        renderHTML: ({ align }) => (align ? { style: `text-align: ${align}` } : {}),
      },
      colspan: { default: 1, rendered: false },
      rowspan: { default: 1, rendered: false },
      colwidth: { default: null, rendered: false },
    }),
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => [tag, { ...HTMLAttributes, ...(tag === 'th' && { scope: 'col' }) }, 0],
  });

const TableHeader = cell('tableHeader', 'th');
const TableCell = cell('tableCell', 'td');

type CellPlace = NonNullable<ReturnType<typeof cellAt>>;

// Where the cell in a row and a column of the same table starts, and the cell.
function cellIn({ table, before }: CellPlace, row: number, column: number) {
  let pos = before + 1;
  for (let at = 0; at < row; at += 1) pos += table.child(at).nodeSize;
  pos += 1;
  for (let at = 0; at < column; at += 1) pos += table.child(row).child(at).nodeSize;
  return { pos, cell: table.child(row).child(column) };
}

// The browser tells the editor where a click put the caret in a task of its own, which this key can come before.
function placeNow(view: EditorView): CellPlace | null {
  view.dom.ownerDocument.dispatchEvent(new Event('selectionchange'));
  return cellAt(view.state.selection.$from);
}

// Puts the caret in the text below the table, in a new line where there is none.
function goBelow(tr: Transaction, { after }: CellPlace): Transaction {
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, tr.doc.type.schema.nodes.paragraph!.create());
  return tr.setSelection(TextSelection.near(tr.doc.resolve(after), 1)).scrollIntoView();
}

// A cell holds one line, so Enter goes to the cell below, and from the last row to the text after the table.
function goDown(view: EditorView): boolean {
  const at = placeNow(view);
  if (!at) return false;
  const { tr } = view.state;
  if (at.row + 1 < at.table.childCount) {
    const { pos, cell } = cellIn(at, at.row + 1, Math.min(at.column, at.table.child(at.row + 1).childCount - 1));
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + cell.nodeSize - 1), -1));
  } else goBelow(tr, at);
  view.dispatch(tr.scrollIntoView());
  return true;
}

// Selects the text of the next cell or the one before, after the last one in a new row. Tab leaves the note from
// anywhere but a table.
function goAlong(view: EditorView, by: 1 | -1): boolean {
  let at = placeNow(view);
  if (!at) return false;
  const { doc, schema, selection, tr } = view.state;
  // Of cells selected by dragging, either way, it goes on from the later end.
  const { $anchorCell, $headCell } = selection as Partial<CellSelection>;
  if ($anchorCell && $headCell) at = cellAt(doc.resolve(Math.max($anchorCell.pos, $headCell.pos) + 1)) ?? at;
  const columns = at.table.child(at.row).childCount;
  let [row, column] = [at.row, at.column + by];
  if (column < 0) [row, column] = [row - 1, row > 0 ? at.table.child(row - 1).childCount - 1 : 0];
  else if (column === columns) [row, column] = [row + 1, 0];
  if (row < 0) return true;
  if (row === at.table.childCount) {
    const { tableRow, tableCell, paragraph } = schema.nodes;
    const cells = at.table.child(0).content.content.map(({ attrs }) => tableCell!.create({ align: attrs.align }, paragraph!.create()));
    tr.insert(at.after - 1, tableRow!.create(null, cells));
    tr.setSelection(TextSelection.near(tr.doc.resolve(at.after), 1));
  } else {
    const { pos, cell } = cellIn(at, row, column);
    tr.setSelection(TextSelection.between(tr.doc.resolve(pos + 1), tr.doc.resolve(pos + cell.nodeSize - 1)));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

type Tools = typeof import('./tableTools');

let loaded: Tools | undefined;
let loading: Promise<Tools> | undefined;

/** The tools for changing tables, which load with the first note that holds one. */
const loadTools = () =>
  (loading ??= import('./tableTools').then(
    (tools) => (loaded = tools),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  ));

/** Runs a table command on the table the caret is in, or does nothing if its tools couldn't be fetched. */
export async function changeTable(editor: Editor, name: TableCommand) {
  try {
    const tools = loaded ?? (await loadTools());
    if (!editor.isDestroyed) tools.runTableCommand(editor, name);
  } catch {
    // Offline with the tools never fetched: the table can still be read and typed in.
  }
}

/** Puts an empty table below what the caret is in, or in place of an empty paragraph, with the caret in its first cell. */
export function insertTable(editor: Editor) {
  const { state, view } = editor;
  const { $from } = state.selection;
  const { table, tableRow, tableHeader, tableCell, paragraph } = state.schema.nodes;
  if (!table || !$from.parent.isTextblock || cellAt($from)) return;
  const row = (cell: NodeType) => tableRow!.create(null, Array.from({ length: 3 }, () => cell.create(null, paragraph!.create())));
  const empty = table.create(null, [row(tableHeader!), row(tableCell!), row(tableCell!)]);
  const around = $from.node(-1);
  const index = $from.index(-1);
  const instead = $from.parent.type === paragraph && !$from.parent.childCount && around.canReplaceWith(index, index + 1, table);
  const at = instead ? $from.before() : $from.after();
  const tr = closeHistory(state.tr.replaceWith(at, $from.after(), empty));
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1), 1)).scrollIntoView());
}

const holdsTable = ({ doc }: EditorState) => {
  let holds = false;
  doc.descendants((node) => {
    holds ||= node.type.spec.tableRole === 'table';
    return !holds && !node.isTextblock;
  });
  return holds;
};

const cellElement = (node: globalThis.Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest('th, td');

// Whether the browser's own selection goes from one cell into another. Firefox selects cells as ranges of their own.
function crossesCells(selection: globalThis.Selection | null): boolean {
  if (!selection) return false;
  const [from, to] = [cellElement(selection.anchorNode), cellElement(selection.focusNode)];
  return selection.rangeCount > 1 || (!!from && !!to && from !== to);
}

// Keeps text selected from one cell into another to the first, where a key pressed on it would join the two, with their
// rows. The tools select whole cells in its place, but not before they have loaded, nor for a drag begun by then.
const withinOneCell = () =>
  new Plugin({
    appendTransaction(_transactions, before, { doc, selection, tr }) {
      if (selection.empty || !(selection instanceof TextSelection)) return null;
      const { $anchor, $head } = selection;
      const from = cellAt($anchor);
      const to = cellAt($head);
      if (!from || !to || from.before !== to.before || $anchor.sameParent($head)) return null;
      // Firefox's ranges don't say where the drag started. The caret was there before.
      const started = before.doc.eq(doc) && before.selection.$anchor.sameParent(before.doc.resolve($head.pos)) ? $head : $anchor;
      const other = started === $head ? $anchor : $head;
      return tr.setSelection(TextSelection.create(doc, started.pos, other.pos > started.pos ? started.end() : started.start()));
    },
    props: {
      handleKeyDown(view) {
        const { ownerDocument } = view.dom;
        if (!(view.state.selection instanceof TextSelection) || !crossesCells(ownerDocument.getSelection())) return false;
        // The browser tells the editor of a new selection in a task of its own, which a key can come before.
        ownerDocument.dispatchEvent(new Event('selectionchange'));
        // ProseMirror puts off setting the browser's own selection until after a drag, and a letter replaces what that holds.
        if (crossesCells(ownerDocument.getSelection())) view.focus();
        return false;
      },
    },
  });

const TableKeys = Extension.create({
  name: 'tableKeys',
  // Ahead of the keys that would split a cell.
  priority: 1001,
  addKeyboardShortcuts() {
    const down = () => goDown(this.editor.view);
    const run = (name: TableCommand) => () => !!loaded && loaded.runTableCommand(this.editor, name);
    return {
      Enter: down,
      'Shift-Enter': down,
      'Mod-Enter': down,
      Tab: () => goAlong(this.editor.view, 1),
      'Shift-Tab': () => goAlong(this.editor.view, -1),
      Backspace: run('clearCells'),
      Delete: run('clearCells'),
    };
  },
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        view: () => {
          const look = () => {
            if (editor.isDestroyed || !holdsTable(editor.state)) return;
            loadTools().then(
              (tools) => !editor.isDestroyed && tools.addTableEditing(editor),
              () => undefined,
            );
          };
          // The editor can't take a plugin while it is being made.
          setTimeout(look);
          return { update: (_view, before) => before.doc !== editor.state.doc && look() };
        },
      }),
      linesIntoCells(),
      caretBelowPasted(),
      withinOneCell(),
    ];
  },
});

// ProseMirror leaves the caret at the end of what was pasted, which is in the last cell of a table.
const caretBelowPasted = () =>
  new Plugin({
    appendTransaction: (transactions, before, { selection, tr }) => {
      if (!transactions.some((each) => each.docChanged && each.getMeta('uiEvent') === 'paste') || cellAt(before.selection.$from)) return null;
      const cell = selection.empty ? cellAt(selection.$from) : null;
      return cell && goBelow(tr, cell);
    },
  });

const withoutSource = (content: Fragment): Fragment =>
  Fragment.from(
    content.content.map((node) => {
      if (node.isTextblock) return node;
      const inside = withoutSource(node.content);
      return node.type.name === 'table' ? node.type.create({ ...node.attrs, source: null }, inside) : node.copy(inside);
    }),
  );

const holdsCells = (node: ProseMirrorNode | null) => node?.type.name === 'table' && (node.childCount > 1 || node.firstChild!.childCount > 1);

// Several lines pasted into a cell go in as one. ProseMirror would read each as a cell of its own.
const linesIntoCells = () => {
  let cellsPasted = false;
  return new Plugin({
    props: {
      // The clipboard also carries what the copied text was in, and a table's markdown is all of the table.
      transformCopied: (slice) => new Slice(withoutSource(slice.content), slice.openStart, slice.openEnd),
      // Cells copied go in as a table of their own, not joined to the text around them.
      transformPasted: ({ content, openStart, openEnd }) =>
        new Slice(content, holdsCells(content.firstChild) ? 0 : openStart, holdsCells(content.lastChild) ? 0 : openEnd),
      transformPastedHTML: (html) => {
        cellsPasted = /<(?:table|t[dhr])\b/i.test(html);
        return html;
      },
      // TipTap types no result that leaves the text to ProseMirror.
      clipboardTextParser: ((pasted: string, $context: ResolvedPos) => {
        if (!cellAt($context)) return null;
        const line = pasted.trim().replace(/\s*\n\s*/g, ' ');
        const spaced = `${/^\s/.test(pasted) ? ' ' : ''}${line}${/\s$/.test(pasted) ? ' ' : ''}`;
        return new Slice(spaced ? Fragment.from($context.doc.type.schema.text(spaced, $context.marks())) : Fragment.empty, 0, 0);
      }) as unknown as (text: string, $context: ResolvedPos) => Slice,
      handlePaste: (view, _event, { content }) => {
        const cells = cellsPasted;
        cellsPasted = false;
        const { $from, $to } = view.state.selection;
        if (cells || !cellAt($from) || !$from.sameParent($to) || content.firstChild?.isInline) return false;
        view.dispatch(view.state.tr.replaceWith($from.pos, $to.pos, lineOf(content)).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
        return true;
      },
    },
  });
};
