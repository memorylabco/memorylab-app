import { Extension, getMarkRange, type Editor, type Range } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { focusNow } from './focusNow';
import { wrapWithBrackets } from './noteLink';

/** The `[[` being typed and the text after it, up to the caret. */
export type LinkQuery = { from: number; to: number; query: string };

/** Where the picker takes the keys it is given while open; it returns whether it used one. */
type TriggerStorage = { onKeyDown: ((event: KeyboardEvent) => boolean) | null };

declare module '@tiptap/core' {
  interface Storage {
    noteLinkTrigger: TriggerStorage;
  }
}

// In a link's text, and as a backslash-escaped bracket, a [[ starts nothing.
const TAKEN = new Set(['link', 'noteLink', 'noteLinkBracket', 'escapedCharacter']);
const NOT_TEXT = '￼';
const PICKER_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Enter']);

type TriggerState = { found: LinkQuery | null; dismissed: number | null };

const key = new PluginKey<TriggerState>('noteLinkTrigger');

function findQuery(state: EditorState): LinkQuery | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  let before = '';
  $from.parent.forEach((node, offset) => {
    const length = Math.min(node.nodeSize, $from.parentOffset - offset);
    if (length <= 0) return;
    const plain = node.isText && !node.marks.some((mark) => TAKEN.has(mark.type.name));
    before += plain ? node.text!.slice(0, length) : NOT_TEXT.repeat(length);
  });
  const open = before.lastIndexOf('[[');
  if (open < 0 || before[open - 1] === '[') return null;
  const query = before.slice(open + 2);
  if (query.includes(']') || query.includes(NOT_TEXT)) return null;
  return { from: $from.start() + open, to: $from.pos, query };
}

/**
 * Finds the `[[` typed before the caret, for the link picker, and while one is open gives it Up, Down and Enter.
 * Escape closes it and leaves the text as typed.
 */
export const NoteLinkTrigger = Extension.create<Record<string, never>, TriggerStorage>({
  name: 'noteLinkTrigger',
  // Ahead of the editor's own keys, such as Enter in a list or a table's cell.
  priority: 1002,

  addStorage: () => ({ onKeyDown: null }),

  addProseMirrorPlugins() {
    const { storage } = this;
    return [
      new Plugin<TriggerState>({
        key,
        state: {
          init: (_config, state) => ({ found: findQuery(state), dismissed: null }),
          apply(tr, previous, _old, state) {
            const found = findQuery(state);
            let dismissed = tr.getMeta(key) === 'dismiss' ? (found?.from ?? null) : previous.dismissed;
            if (dismissed !== null && tr.docChanged) dismissed = tr.mapping.map(dismissed);
            // A dismissed [[ stays closed only while the caret stays in it.
            if (dismissed !== found?.from) dismissed = null;
            return { found, dismissed };
          },
        },
        props: {
          decorations(state) {
            const open = linkQuery(state);
            return open ? DecorationSet.create(state.doc, [Decoration.inline(open.from, open.to, { class: 'note-link-typing' })]) : null;
          },
          handleKeyDown(view, event) {
            if (!linkQuery(view.state) || event.isComposing) return false;
            if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
            if (event.key === 'Escape') {
              view.dispatch(view.state.tr.setMeta(key, 'dismiss'));
              return true;
            }
            return PICKER_KEYS.has(event.key) && (storage.onKeyDown?.(event) ?? false);
          },
        },
      }),
    ];
  },
});

/** The `[[` the picker is open for, or null. */
export function linkQuery(state: EditorState): LinkQuery | null {
  const trigger = key.getState(state);
  if (!trigger?.found || trigger.dismissed === trigger.found.from) return null;
  return trigger.found;
}

/**
 * Replaces the `[[` and its query with a link to the note, as v1 writes one, and leaves the caret after it. Returns a
 * function that puts the typed text back, which follows the link through later edits, does nothing once the link is
 * gone, and says whether it put the text back.
 */
export function linkTo(editor: Editor, query: LinkQuery, note: { id: string; title: string }): () => boolean {
  // v1 names the link to an untitled note this way.
  const title = note.title.trim() ? note.title : 'Untitled';
  const typed = editor.state.doc.textBetween(query.from, query.to);
  focusNow(editor)
    .insertContentAt({ from: query.from, to: query.to }, wrapWithBrackets([{ type: 'text', text: title }], note.id))
    .run();

  const length = title.length + 4;
  let at: Range | null = { from: query.from, to: query.from + length };
  const follow = ({ transaction }: { transaction: Transaction }) => {
    if (!at || !transaction.docChanged) return;
    const from = transaction.mapping.map(at.from, 1);
    const to = transaction.mapping.map(at.to, -1);
    at = to - from === length ? { from, to } : null;
    if (!at) editor.off('transaction', follow);
  };
  editor.on('transaction', follow);

  return () => {
    editor.off('transaction', follow);
    const range = at;
    at = null;
    if (!range || editor.isDestroyed) return false;
    const { doc, schema } = editor.state;
    const text = getMarkRange(doc.resolve(range.from + 2), schema.marks.noteLink!, { noteId: note.id });
    const intact =
      text?.from === range.from + 2 &&
      text.to === range.to - 2 &&
      doc.textBetween(range.from, range.from + 2) === '[[' &&
      doc.textBetween(range.to - 2, range.to) === ']]';
    if (intact) focusNow(editor).insertContentAt(range, { type: 'text', text: typed }).run();
    return intact;
  };
}

/** Types `[[` at the caret, taking any selected text as the query, so the picker opens. */
export function startNoteLink(editor: Editor) {
  const { from, to } = editor.state.selection;
  const selected = editor.state.doc.textBetween(from, to, ' ');
  // As text, so nothing in it is read as HTML.
  focusNow(editor).insertContentAt({ from, to }, { type: 'text', text: `[[${selected}` }).run();
}
