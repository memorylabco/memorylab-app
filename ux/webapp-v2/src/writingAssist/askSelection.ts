import { Extension, type Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, Mark, Slice, type Node as ProseMirrorNode, type ResolvedPos, type Schema } from '@tiptap/pm/model';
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

const withoutSourceMarks = (marks: readonly Mark[]) => marks.filter((mark) => !SOURCE_MARKS.has(mark.type.name));

function marksAt($from: ResolvedPos, $to: ResolvedPos): readonly Mark[] {
  return withoutSourceMarks($from.pos === $to.pos ? $from.marks() : ($from.marksAcross($to) ?? []));
}

/** Text in the selection with formatting of its own, or a note link, which the answer may hold again. */
type Run = { text: string; marks: readonly Mark[]; brackets?: { open: readonly Mark[]; close: readonly Mark[] } };

const isLink = (run: Run) => run.brackets !== undefined || run.marks.some((mark) => mark.type.name === 'link');

function runsIn(doc: ProseMirrorNode, range: Range, base: readonly Mark[]): Run[] {
  const runs: Run[] = [];
  let link: { open: readonly Mark[]; text: string; marks: readonly Mark[] | null } | null = null;
  let end = -1;
  doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (!node.isText) return;
    const from = Math.max(range.from, pos);
    const to = Math.min(range.to, pos + node.nodeSize);
    const text = node.text!.slice(from - pos, to - pos);
    const bracket = node.marks.find((mark) => mark.type.name === 'noteLinkBracket');
    if (bracket) {
      if (bracket.attrs.side === 'open' && text === '[[') link = { open: node.marks, text: '', marks: null };
      else if (link?.marks && text === ']]') runs.push({ text: link.text, marks: link.marks, brackets: { open: link.open, close: node.marks } });
      if (bracket.attrs.side !== 'open') link = null;
      return;
    }
    if (link && node.marks.some((mark) => mark.type.name === 'noteLink')) {
      link.text += text;
      link.marks ??= withoutSourceMarks(node.marks);
      return;
    }
    link = null;
    const marks = withoutSourceMarks(node.marks);
    if (Mark.sameSet(marks, base)) return;
    const last = runs.at(-1);
    if (last && !last.brackets && end === from && Mark.sameSet(last.marks, marks)) last.text += text;
    else runs.push({ text, marks });
    end = to;
  });
  return runs;
}

type Piece = { text: string; marks: readonly Mark[]; placed?: boolean };

const isWordCharacter = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}_]/u.test(character);

// Where the text stands as a whole in the piece, not as part of a longer word.
function indexOf(piece: string, text: string) {
  for (let at = piece.indexOf(text); at >= 0; at = piece.indexOf(text, at + 1)) {
    const cutsBefore = isWordCharacter(text[0]) && isWordCharacter(piece[at - 1]);
    const cutsAfter = isWordCharacter(text.at(-1)) && isWordCharacter(piece[at + text.length]);
    if (!cutsBefore && !cutsAfter) return at;
  }
  return -1;
}

// Puts `made` in place of the first unplaced occurrence of `text` in the pieces.
function place(pieces: Piece[], text: string, made: Piece[]): boolean {
  if (!text) return false;
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]!;
    if (piece.placed) continue;
    const at = indexOf(piece.text, text);
    if (at < 0) continue;
    const before = { text: piece.text.slice(0, at), marks: piece.marks };
    const after = { text: piece.text.slice(at + text.length), marks: piece.marks };
    pieces.splice(index, 1, before, ...made.map((part) => ({ ...part, placed: true })), after);
    return true;
  }
  return false;
}

/**
 * The answer's lines, with the selection's note links, web links and formatting put back on the text of theirs the
 * answer keeps: the AI reads the selection as plain text and answers in it. Also the links it leaves out.
 */
function carriedOver(state: EditorState, range: Range, lines: string[], base: readonly Mark[]) {
  const pieces = lines.map((line) => [{ text: line, marks: base }] as Piece[]);
  const leftOut: Run[] = [];
  for (const run of runsIn(state.doc, range, base)) {
    const { brackets } = run;
    const made = brackets
      ? [
          { text: '[[', marks: brackets.open },
          { text: run.text, marks: run.marks },
          { text: ']]', marks: brackets.close },
        ]
      : [{ text: run.text, marks: run.marks }];
    const kept =
      (brackets && pieces.some((line) => place(line, `[[${run.text}]]`, made))) || pieces.some((line) => place(line, run.text, made));
    if (!kept && isLink(run)) leftOut.push(run);
  }
  const nodes = pieces.map((line) => line.filter((piece) => piece.text).map((piece) => state.schema.text(piece.text, piece.marks)));
  return { nodes, leftOut: leftOut.map((run) => run.text) };
}

/** The text of each link in the range that the answer leaves out, as `applyAnswer` would put the answer in. */
export function linksLeftOut(state: EditorState, range: Range, answer: string): string[] {
  const $from = state.doc.resolve(range.from);
  if ($from.parent.type.spec.code) return [];
  return carriedOver(state, range, linesOf(answer), marksAt($from, state.doc.resolve(range.to))).leftOut;
}

const paragraphs = (schema: Schema, lines: ProseMirrorNode[][]) =>
  Fragment.from(lines.map((line) => schema.nodes.paragraph!.create(null, line)));

/** The answer as content typed over the range would be: one line as text, several as paragraphs. */
function answerSlice(state: EditorState, range: Range, answer: string): Slice {
  const { schema, doc } = state;
  const $from = doc.resolve(range.from);
  if ($from.parent.type.spec.code) return new Slice(Fragment.from(schema.text(answer.replace(/\r\n?/g, '\n'))), 0, 0);
  const { nodes } = carriedOver(state, range, linesOf(answer), marksAt($from, doc.resolve(range.to)));
  if (nodes.length === 1) return new Slice(Fragment.from(nodes[0]), 0, 0);
  return new Slice(paragraphs(schema, nodes), 1, 1);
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
    const added = paragraphs(state.schema, carriedOver(state, range, linesOf(answer), []).nodes);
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
