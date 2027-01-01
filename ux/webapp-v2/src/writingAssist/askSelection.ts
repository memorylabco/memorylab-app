import { askable, type Asked, type Placement, type Range, rewritten, type Shape } from '@memorylab/core/rewrite';
import { Extension, type Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { withShortcutKey } from '../frame/shortcuts';

type AskStorage = { onAsk: ((asked: Asked) => void) | null };

declare module '@tiptap/core' {
  interface Storage {
    askSelection: AskStorage;
  }
}

// The range follows every edit, highlighted while its prompt is open.
type AskState = (Range & { shown: boolean }) | null;

const key = new PluginKey<AskState>('askSelection');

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
  const { tr, at, before } = rewritten(editor.state, range, answer, placement, shape);
  tr.setMeta(key, null);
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
