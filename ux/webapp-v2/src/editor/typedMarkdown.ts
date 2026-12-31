import { runsOn, typedBlocks, typedFormat, type TypedFormat } from '@memorylab/core';
import {
  createChainableState,
  Extension,
  nodeInputRule,
  textblockTypeInputRule,
  wrappingInputRule,
  type InputRule,
} from '@tiptap/core';
import { closeHistory, redo, undo } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode, Schema, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

/** The last formatting typed, and the documents before and after it, while nothing but text typed after it has changed. */
type Applied = { typed: ProseMirrorNode; formatted: ProseMirrorNode; end: number; format?: TypedFormat };

const key = new PluginKey<Applied | null>('typedMarkdown');

const blockRules = ({ nodes }: Schema): InputRule[] => [
  textblockTypeInputRule({
    find: typedBlocks.heading,
    type: nodes.heading!,
    getAttributes: (match: RegExpMatchArray) => ({ level: match[1]!.length }),
  }),
  wrappingInputRule({ find: typedBlocks.blockquote, type: nodes.blockquote! }),
  wrappingInputRule({ find: typedBlocks.bulletList, type: nodes.bulletList! }),
  wrappingInputRule({
    find: typedBlocks.orderedList,
    type: nodes.orderedList!,
    getAttributes: (match: RegExpMatchArray) => ({ start: Number(match[1]) }),
    joinPredicate: (match, list) => list.childCount + list.attrs.start === Number(match[1]),
  }),
  textblockTypeInputRule({
    find: typedBlocks.codeBlock,
    type: nodes.codeBlock!,
    getAttributes: (match: RegExpMatchArray) => ({ language: match[1] ?? null }),
  }),
  nodeInputRule({ find: typedBlocks.horizontalRule, type: nodes.horizontalRule! }),
];

function formatted(state: EditorState, text: string, after: string): { tr: Transaction; format: TypedFormat } | null {
  const format = typedFormat(text, after);
  const type = format && state.schema.marks[format.mark];
  if (!type) return null;
  const to = state.selection.from;
  const { length } = format.marker;
  const from = to - format.content.length - 2 * length;
  let taken = false;
  state.doc.nodesBetween(from, to, (node, pos) => {
    // A marker the note escaped is text, and code takes no other formatting.
    taken ||= node.marks.some(
      (mark) => (mark.type.name === 'escapedCharacter' && pos < from + length) || (mark.type !== type && mark.type.excludes(type)),
    );
  });
  if (taken) return null;
  const tr = state.tr.delete(to - length, to).delete(from, from + length);
  tr.addMark(from, from + format.content.length, type.create()).removeStoredMark(type);
  return { tr, format };
}

function block(state: EditorState, text: string, pressed: string): Transaction | null {
  for (const rule of blockRules(state.schema)) {
    const match = (rule.find as RegExp).exec(text + pressed);
    if (!match) continue;
    const { tr } = state;
    const { from: to } = state.selection;
    const range = { from: to - (match[0].length - pressed.length), to };
    const props = { state: createChainableState({ state, transaction: tr }), range, match };
    if (rule.handler(props as unknown as Parameters<InputRule['handler']>[0]) !== null && tr.docChanged) return tr;
  }
  return null;
}

// As an edit of its own, so Undo takes back the formatting and leaves what was typed.
function format(view: EditorView, pressed = ''): boolean {
  const { state } = view;
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || $cursor.parent.type.spec.code || $cursor.marks().some((mark) => mark.type.spec.code)) return false;
  const { parent, parentOffset } = $cursor;
  const between = (from: number, to: number) => parent.textBetween(from, to, undefined, (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : '￼'));
  const text = between(0, parentOffset);
  const inline = pressed ? null : formatted(state, text, between(parentOffset, parent.content.size));
  // A table's cell holds no blocks.
  const inCell = !!$cursor.node(-1)?.type.spec.tableRole;
  const tr = inline?.tr ?? (inCell ? null : block(state, text, pressed));
  if (!tr) return false;
  view.dispatch(closeHistory(tr.scrollIntoView()));
  const applied: Applied = { typed: state.doc, formatted: view.state.doc, end: view.state.selection.from, format: inline?.format };
  // What is typed next is an edit of its own too.
  view.dispatch(closeHistory(view.state.tr.setMeta(key, applied)));
  return true;
}

// Undoes back to the text as it was typed, or changes nothing.
function giveBack(view: EditorView, { typed }: Applied): boolean {
  let undone = 0;
  while (undone < 10 && !view.state.doc.eq(typed) && undo(view.state, view.dispatch)) undone += 1;
  if (view.state.doc.eq(typed)) return true;
  while (undone > 0 && redo(view.state, view.dispatch)) undone -= 1;
  return false;
}

// What has been typed straight after the formatting, where that is all that has changed since.
function textSince(state: EditorState, { formatted, end }: Applied): Slice | null {
  const { $from } = state.selection;
  if ($from.pos <= end || !state.doc.resolve(end).sameParent($from)) return null;
  return state.tr.delete(end, $from.pos).doc.eq(formatted) ? state.doc.slice(end, $from.pos) : null;
}

const TypedMarkdownKeys = Extension.create({
  name: 'typedMarkdownKeys',
  // Ahead of the editor's own keys.
  priority: 1000,
  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Enter: () => format(editor.view, '\n'),
      Backspace: () => {
        const applied = key.getState(editor.state);
        return !!applied && editor.state.doc.eq(applied.formatted) && giveBack(editor.view, applied);
      },
    };
  },
});

/**
 * Formats a note or a page as markdown is typed in it, only where the characters it takes away can't be part of a sum,
 * of code or of the sentence. Undo, and Backspace straight after, give back what was typed.
 */
export const TypedMarkdown = Extension.create({
  name: 'typedMarkdown',
  // After what else takes typed text, such as a link.
  priority: 1,

  onBeforeCreate() {
    // TipTap's own rules take characters out of sums and code. Markdown pasted as plain text stays text.
    this.editor.options.enableInputRules = false;
    this.editor.options.enablePasteRules = ['link'];
  },

  addExtensions: () => [TypedMarkdownKeys],

  addProseMirrorPlugins() {
    return [
      new Plugin<Applied | null>({
        key,
        state: {
          init: () => null,
          apply(tr, applied, _old, state) {
            const set = tr.getMeta(key) as Applied | undefined;
            if (set) return set;
            if (!applied || (!tr.docChanged && !tr.selectionSet)) return applied;
            const { from, empty } = state.selection;
            return tr.docChanged && empty && from > applied.end && textSince(state, applied) ? applied : null;
          },
        },
        props: {
          handleTextInput(view, from, to, text, insert) {
            if (view.composing) return false;
            const applied = key.getState(view.state);
            const joins = applied?.format && view.state.doc.eq(applied.formatted) && runsOn(applied.format, text);
            if (joins && giveBack(view, applied)) view.dispatch(view.state.tr.insertText(text).scrollIntoView());
            else view.dispatch(insert());
            format(view);
            return true;
          },
          handleDOMEvents: {
            compositionend(view) {
              // ProseMirror reads what was composed in a task of its own.
              setTimeout(() => {
                if (view.isDestroyed || view.composing) return;
                const applied = key.getState(view.state);
                const since = applied && textSince(view.state, applied);
                const runs = since && applied.format && runsOn(applied.format, since.content.textBetween(0, since.content.size));
                if (runs && giveBack(view, applied)) view.dispatch(view.state.tr.replaceSelection(since));
                format(view);
              });
              return false;
            },
          },
        },
      }),
    ];
  },
});
