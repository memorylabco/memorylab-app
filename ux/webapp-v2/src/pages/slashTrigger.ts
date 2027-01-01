import { Extension } from '@tiptap/core';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';

/** The `/` a line starts with and the text after it, up to the caret. */
export type SlashQuery = { from: number; to: number; query: string };

/** Where the menu takes the keys it is given while open; it returns whether it used one. */
type TriggerStorage = { onKeyDown: ((event: KeyboardEvent) => boolean) | null };

declare module '@tiptap/core' {
  interface Storage {
    slashTrigger: TriggerStorage;
  }
}

const MENU_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Enter']);

const key = new PluginKey<SlashQuery | null>('slashTrigger');

const LINES = new Set(['paragraph', 'heading']);

/** The line the caret is at the end of, unless it is in a table's cell, which holds no other block. */
function lineAt({ selection: { empty, $from } }: EditorState) {
  const { parent } = $from;
  if (!empty || !LINES.has(parent.type.name) || $from.parentOffset < parent.content.size) return null;
  if ($from.node(-1)?.type.spec.tableRole) return null;
  return { from: $from.start(), to: $from.pos, text: parent.textBetween(0, parent.content.size, undefined, '￼') };
}

// The editor can take typed text before it has heard where a click put the caret, so the old selection can't say.
function wasEmpty({ doc }: EditorState, from: number) {
  const parent = from <= doc.content.size ? doc.resolve(from).parent : null;
  return parent !== null && LINES.has(parent.type.name) && parent.content.size === 0;
}

/** Finds the `/` typed on an empty line, for the menu, and while that is open gives it Up, Down and Enter. Escape closes it. */
export const SlashTrigger = Extension.create<Record<string, never>, TriggerStorage>({
  name: 'slashTrigger',
  // Ahead of the editor's own keys, such as Enter in a list.
  priority: 1002,

  addStorage: () => ({ onKeyDown: null }),

  addProseMirrorPlugins() {
    const { storage } = this;
    return [
      new Plugin<SlashQuery | null>({
        key,
        state: {
          init: () => null,
          apply(tr, open, old, state) {
            if (tr.getMeta(key) === 'close') return null;
            const line = lineAt(state);
            if (!line?.text.startsWith('/')) return null;
            const stays = open && tr.mapping.map(open.from, -1) === line.from;
            const typed = !open && tr.docChanged && !isHistoryTransaction(tr) && line.text === '/' && wasEmpty(old, line.from);
            return stays || typed ? { from: line.from, to: line.to, query: line.text.slice(1) } : null;
          },
        },
        props: {
          handleKeyDown(view, event) {
            if (!storage.onKeyDown || !slashQuery(view.state) || event.isComposing) return false;
            if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
            if (event.key === 'Escape') {
              view.dispatch(view.state.tr.setMeta(key, 'close'));
              return true;
            }
            return MENU_KEYS.has(event.key) && storage.onKeyDown(event);
          },
        },
      }),
    ];
  },
});

/** The `/` the menu is open for, or null. */
export const slashQuery = (state: EditorState): SlashQuery | null => key.getState(state) ?? null;
