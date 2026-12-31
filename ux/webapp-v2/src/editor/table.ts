import { canDrawTable, markdownSourceText, tableGrid, writeTable, type PastedTable } from '@memorylab/core';
import { Extension, Node, type Editor, type JSONContent, type MarkdownToken } from '@tiptap/core';
import { DOMParser, Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos, type Schema } from '@tiptap/pm/model';
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state';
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
  const rows = tableGrid(table as unknown as PastedTable).map((row, at) =>
    tableRow!.create(
      null,
      row.map((cell) => (at === 0 ? tableHeader! : tableCell!).create(null, paragraph!.create(null, cell && lineOf(DOMParser.fromSchema(schema).parseSlice(cell as unknown as HTMLElement).content)))),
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

/** The cell a position is in, how deep it is, and its row and table. */
export function cellAt($pos: ResolvedPos) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.spec.tableRole === 'cell' || $pos.node(depth).type.spec.tableRole === 'header_cell') {
      return { depth, column: $pos.index(depth - 1), row: $pos.index(depth - 2), table: $pos.node(depth - 2), before: $pos.before(depth - 2), after: $pos.after(depth - 2) };
    }
  }
  return null;
}

// A cell holds one line, so Enter goes to the cell below, and from the last row to the text after the table.
function goDown(view: EditorView): boolean {
  const { state } = view;
  const at = cellAt(state.selection.$from);
  if (!at) return false;
  const { tr } = state;
  if (at.row + 1 < at.table.childCount) {
    let below = at.before + 1;
    for (let row = 0; row <= at.row; row += 1) below += at.table.child(row).nodeSize;
    const next = at.table.child(at.row + 1);
    const column = Math.min(at.column, next.childCount - 1);
    below += 1;
    for (let index = 0; index < column; index += 1) below += next.child(index).nodeSize;
    tr.setSelection(TextSelection.near(tr.doc.resolve(below + next.child(column).nodeSize - 1), -1));
  } else {
    if (!tr.doc.resolve(at.after).nodeAfter?.isTextblock) tr.insert(at.after, state.schema.nodes.paragraph!.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(at.after), 1));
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

const holdsTable = ({ doc }: EditorState) => {
  let holds = false;
  doc.descendants((node) => {
    holds ||= node.type.spec.tableRole === 'table';
    return !holds && !node.isTextblock;
  });
  return holds;
};

const TableKeys = Extension.create({
  name: 'tableKeys',
  // Ahead of the keys that would split a cell.
  priority: 1001,
  addKeyboardShortcuts() {
    const down = () => goDown(this.editor.view);
    const run = (name: TableCommand) => () => !!loaded && loaded.runTableCommand(this.editor, name);
    // Tab leaves the note from anywhere but a table.
    const inTable = (name: TableCommand) => () => cellAt(this.editor.state.selection.$from) !== null && (run(name)() || true);
    return {
      Enter: down,
      'Shift-Enter': down,
      'Mod-Enter': down,
      Tab: inTable('nextCell'),
      'Shift-Tab': inTable('previousCell'),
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
    ];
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

// Several lines pasted into a cell go in as one. ProseMirror would read each as a cell of its own.
const linesIntoCells = () => {
  let cellsPasted = false;
  return new Plugin({
    props: {
      // The clipboard also carries what the copied text was in, and a table's markdown is all of the table.
      transformCopied: (slice) => new Slice(withoutSource(slice.content), slice.openStart, slice.openEnd),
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
