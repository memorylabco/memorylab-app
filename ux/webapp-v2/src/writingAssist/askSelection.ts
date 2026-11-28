import { Extension, type Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, Slice, type Mark, type ResolvedPos, type Schema } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { withShortcutKey } from '../frame/shortcuts';

export type Range = { from: number; to: number };

/** The text ⌘J was pressed on, and where it is. */
export type Asked = Range & { text: string };

type AskStorage = { onAsk: ((asked: Asked) => void) | null };

declare module '@tiptap/core' {
  interface Storage {
    askSelection: AskStorage;
  }
}

// The range follows every edit, highlighted while its prompt is open.
type AskState = (Range & { shown: boolean }) | null;

const key = new PluginKey<AskState>('askSelection');

// Marks that record how the loaded markdown was written, which text the AI wrote never had.
const SOURCE_MARKS = new Set(['escapedCharacter', 'noteLinkBracket']);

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
            const { selection, doc } = view.state;
            if (!storage.onAsk || selection.empty || selection instanceof NodeSelection) return false;
            const { from, to } = TextSelection.between(doc.resolve(selection.from), doc.resolve(selection.to));
            const text = doc.textBetween(from, to, '\n');
            if (!text.trim()) return false;
            storage.onAsk({ from, to, text });
            return true;
          },
        },
      }),
    ];
  },
});

/** Where the asked text now is, after any edits since. */
export const askedRange = (state: EditorState): Range | null => key.getState(state) ?? null;

export const followRange = (editor: Editor, range: Range, shown: boolean) => editor.view.dispatch(editor.state.tr.setMeta(key, { ...range, shown }));

export const stopFollowing = (editor: Editor) => {
  if (!editor.isDestroyed && askedRange(editor.state)) editor.view.dispatch(editor.state.tr.setMeta(key, null));
};

const linesOf = (answer: string) =>
  answer
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');

function marksAt($from: ResolvedPos, $to: ResolvedPos): readonly Mark[] {
  const marks = $from.pos === $to.pos ? $from.marks() : ($from.marksAcross($to) ?? []);
  return marks.filter((mark) => !SOURCE_MARKS.has(mark.type.name));
}

const paragraphs = (schema: Schema, lines: string[], marks: readonly Mark[] = []) =>
  Fragment.from(lines.map((line) => schema.nodes.paragraph!.create(null, schema.text(line, marks))));

/** The answer as content typed over the range would be: one line as text, several as paragraphs. */
function answerSlice(state: EditorState, range: Range, answer: string): Slice {
  const { schema, doc } = state;
  const $from = doc.resolve(range.from);
  if ($from.parent.type.spec.code) return new Slice(Fragment.from(schema.text(answer.replace(/\r\n?/g, '\n'))), 0, 0);
  const lines = linesOf(answer);
  const marks = marksAt($from, doc.resolve(range.to));
  if (lines.length === 1) return new Slice(Fragment.from(schema.text(lines[0]!, marks)), 0, 0);
  return new Slice(paragraphs(schema, lines, marks), 1, 1);
}

export type Placement = 'replace' | 'below';

/**
 * Puts the answer over the range, or in paragraphs after the block it ends in, as one edit of its own: it saves and
 * undoes as typing does. `undo` takes the edit back while what it wrote is unchanged, until `forget` is called.
 */
export function applyAnswer(editor: Editor, range: Range, answer: string, placement: Placement): { undo: () => void; forget: () => void } {
  const { state } = editor;
  const before = placement === 'replace' ? state.doc.slice(range.from, range.to) : Slice.empty;
  let tr: Transaction;
  let at: Range;
  if (placement === 'replace') {
    const slice = answerSlice(state, range, answer);
    tr = state.tr.replace(range.from, range.to, slice);
    at = { from: tr.mapping.map(range.from, -1), to: tr.mapping.map(range.to, 1) };
  } else {
    const $to = state.doc.resolve(range.to);
    const after = $to.after($to.depth);
    const added = paragraphs(state.schema, linesOf(answer));
    tr = state.tr.insert(after, added);
    at = { from: after, to: after + added.size };
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(at.to), -1)).setMeta(key, null).scrollIntoView();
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
