import type { Editor } from '@tiptap/core';
import { Plugin, TextSelection, type Command, type Transaction } from '@tiptap/pm/state';
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  CellSelection,
  deleteCellSelection,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  tableEditing,
} from '@tiptap/pm/tables';

// A markdown table's first row is its header, and its columns are aligned as the header is.
function asMarkdownHoldsIt(tr: Transaction): boolean {
  const { tableHeader, tableCell } = tr.doc.type.schema.nodes;
  let changed = false;
  tr.doc.descendants((table, pos) => {
    if (table.type.spec.tableRole !== 'table') return !table.isTextblock;
    // A header added just now has none of its own.
    const aligns: (string | null)[] = [];
    table.forEach((row) => row.forEach((cell, _pos, column) => void (aligns[column] ??= cell.attrs.align)));
    table.forEach((row, rowOffset, at) => {
      row.forEach((cell, cellOffset, column) => {
        const type = at === 0 ? tableHeader! : tableCell!;
        const align = aligns[column] ?? null;
        if (cell.type === type && cell.attrs.align === align) return;
        tr.setNodeMarkup(pos + rowOffset + cellOffset + 2, type, { ...cell.attrs, align });
        changed = true;
      });
    });
    return false;
  });
  return changed;
}

const tidy = new Plugin({
  appendTransaction(transactions, _old, state) {
    if (!transactions.some((tr) => tr.docChanged)) return null;
    const { tr } = state;
    return asMarkdownHoldsIt(tr) ? tr : null;
  },
});

const editing = tableEditing();

/** Adds selecting cells by dragging, and keeping a table's rows the same length, to an editor without them. */
export function addTableEditing(editor: Editor) {
  for (const plugin of [editing, tidy]) if (!editor.state.plugins.includes(plugin)) editor.registerPlugin(plugin);
}

const wholeTable = ({ selection }: { selection: unknown }) => selection instanceof CellSelection && selection.isRowSelection() && selection.isColSelection();

const orTable =
  (command: Command): Command =>
  (state, dispatch, view) =>
    command(state, dispatch, view) || deleteTable(state, dispatch);

const nextCell: Command = (state, dispatch, view) =>
  goToNextCell(1)(state, dispatch) || (addRowAfter(state, undefined) && addRowAfter(state, dispatch) && (!view || goToNextCell(1)(view.state, dispatch)));

/** What the table the caret is in can be asked to do. */
export const tableCommands = {
  addRowBefore,
  addRowAfter,
  addColumnBefore,
  addColumnAfter,
  // The last row or column takes the table with it.
  deleteRow: orTable(deleteRow),
  deleteColumn: orTable(deleteColumn),
  deleteTable: deleteTable as Command,
  nextCell,
  // Out of the first cell, the caret stays.
  previousCell: ((state, dispatch) => goToNextCell(-1)(state, dispatch) || true) as Command,
  // Every cell selected takes the table with it.
  clearCells: ((state, dispatch) => (wholeTable(state) ? deleteTable : deleteCellSelection)(state, dispatch)) as Command,
};

export type TableCommand = keyof typeof tableCommands;

export function runTableCommand(editor: Editor, name: TableCommand): boolean {
  const { view } = editor;
  const done = tableCommands[name](view.state, view.dispatch, view);
  // A row or a column added or taken away can leave cells selected, where typing would replace them.
  if (done && name !== 'nextCell' && name !== 'previousCell' && view.state.selection instanceof CellSelection) {
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.selection.$headCell, 1)));
  }
  return done;
}
