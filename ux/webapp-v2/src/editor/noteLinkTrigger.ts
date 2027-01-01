import { typedLink, type LinkQuery } from '@memorylab/core';
import { Extension, getMarkRange, type Editor, type Range } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { focusNow } from './focusNow';
import { wrapWithBrackets } from './noteLink';

/** Where the picker takes the keys it is given while open; it returns whether it used one. */
type TriggerStorage = { onKeyDown: ((event: KeyboardEvent) => boolean) | null };

declare module '@tiptap/core' {
  interface Storage {
    noteLinkTrigger: TriggerStorage;
  }
}

const PICKER_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Enter']);

type TriggerState = { found: LinkQuery | null; dismissed: number | null };

const key = new PluginKey<TriggerState>('noteLinkTrigger');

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
          init: (_config, state) => ({ found: typedLink(state.selection), dismissed: null }),
          apply(tr, previous, _old, state) {
            const found = typedLink(state.selection);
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

// Whether anything that isn't text, such as a rule, lies between the two places.
function holdsBlock(doc: Node, from: number, to: number): boolean {
  let holds = false;
  doc.nodesBetween(from, to, (node) => {
    holds ||= node.isLeaf && !node.isText;
    return !holds;
  });
  return holds;
}

const textAt = (doc: Node, pos: number, direction: 1 | -1) => Selection.findFrom(doc.resolve(pos), direction, true)?.from;
const takesLink = (doc: Node, pos: number | undefined): pos is number => pos !== undefined && doc.resolve(pos).parent.isTextblock && !doc.resolve(pos).parent.type.spec.code;

// The start of the first text from there on that can hold a link.
function linkableBelow(doc: Node, from: number): number | undefined {
  for (let pos = textAt(doc, from, 1); pos !== undefined; pos = textAt(doc, doc.resolve(pos).after(), 1)) if (takesLink(doc, pos)) return pos;
  return undefined;
}

/**
 * Where the selected text starts and ends, in from the edges of paragraphs it takes nothing of, as Shift and Down can
 * reach the start of the next one. An end that is no place for a link, after a rule or in code, is the start of the
 * first text below that is. Cells selected by dragging are ranges of their own.
 */
function selectedText({ doc, selection }: EditorState): { from: number; to: number | undefined } {
  const from = Math.min(...selection.ranges.map(({ $from }) => $from.pos));
  const to = Math.max(...selection.ranges.map(({ $to }) => $to.pos));
  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  if (selection.empty || ($from.sameParent($to) && $from.parent.type.spec.code)) return { from, to: takesLink(doc, to) ? to : undefined };
  const below = $from.parent.isTextblock && $from.parentOffset < $from.parent.content.size ? undefined : textAt(doc, $from.parent.isTextblock ? $from.after() : from, 1);
  const above = $to.parent.isTextblock && $to.parentOffset > 0 ? undefined : textAt(doc, $to.parent.isTextblock ? $to.before() : to, -1);
  const start = below !== undefined && below <= to && !holdsBlock(doc, from, below) ? below : from;
  const ends = [above !== undefined && above >= from && !holdsBlock(doc, above, to) ? above : undefined, to, linkableBelow(doc, $to.parent.isTextblock ? $to.after() : to)];
  const end = ends.find((pos) => takesLink(doc, pos));
  return { from: start, to: end };
}

const LINKS = new Set(['link', 'noteLink', 'noteLinkBracket']);
const linkOn = (node: Node | null) => node?.marks.find((mark) => LINKS.has(mark.type.name));

/** The position, or the end of the link it is inside, brackets and all. */
function outsideLink(doc: Node, pos: number): number {
  let $pos = doc.resolve(pos);
  for (;;) {
    const before = linkOn($pos.nodeBefore);
    const after = linkOn($pos.nodeAfter);
    if (!before || !after) return $pos.pos;
    // Within one piece of a link, its brackets or its text, the rest of it is still to come.
    const within = $pos.textOffset > 0;
    const ends = before.attrs.side === 'close' || after.attrs.side === 'open' || (before.type.name === 'link' && !before.eq(after));
    if (!within && ends) return $pos.pos;
    $pos = doc.resolve($pos.pos + $pos.nodeAfter!.nodeSize);
  }
}

/** Types `[[` at a position and puts the caret at `caret`, or gives null where that would open no picker for it. */
function withBrackets(state: EditorState, at: number, caret: number, before = ''): Transaction | null {
  const marks = state.doc.resolve(at).marks().filter((mark) => !LINKS.has(mark.type.name) && mark.type.name !== 'escapedCharacter');
  const typed = `${before}[[`;
  const tr = state.tr.insert(at, state.schema.text(typed, marks));
  tr.setSelection(TextSelection.create(tr.doc, caret + typed.length));
  return typedLink(tr.selection)?.from === at + before.length ? tr : null;
}

/**
 * Types `[[` and nothing else, so the picker opens: before the selected text, which it then searches for, or after text
 * it can't search for, such as two paragraphs or a link. It does nothing in code, which holds no links.
 */
export function startNoteLink(editor: Editor) {
  focusNow(editor).run();
  const { state } = editor;
  if (linkQuery(state)) return;
  const { from, to } = selectedText(state);
  if (to === undefined) return;
  const end = outsideLink(state.doc, to);
  const inOneBlock = from < to && state.doc.resolve(from).sameParent(state.doc.resolve(to));
  const tr = (inOneBlock ? withBrackets(state, from, to) : null) ?? withBrackets(state, end, end) ?? withBrackets(state, end, end, ' ');
  if (tr) editor.view.dispatch(closeHistory(tr).scrollIntoView());
}
