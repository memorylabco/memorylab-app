import { Extension, type Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, Mark, Slice, type Node as ProseMirrorNode, type Schema } from '@tiptap/pm/model';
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

/** The selected text ⌘J would ask about, or null where there is none. */
export function askable({ selection, doc }: EditorState): Asked | null {
  if (selection.empty || selection instanceof NodeSelection) return null;
  const between = TextSelection.between(doc.resolve(selection.from), doc.resolve(selection.to));
  const { from, to } = wholeLinks(doc, between);
  const text = doc.textBetween(from, to, '\n');
  return text.trim() ? { from, to, text } : null;
}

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

const linesOf = (answer: string) =>
  answer
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');

const withoutSourceMarks = (marks: readonly Mark[]) => marks.filter((mark) => !SOURCE_MARKS.has(mark.type.name));

const isBracket = (node: ProseMirrorNode) => node.marks.some((mark) => mark.type.name === 'noteLinkBracket');
const inLink = (node: ProseMirrorNode | null | undefined) =>
  !!node?.isText && node.marks.some((mark) => mark.type.name === 'noteLink' || mark.type.name === 'noteLinkBracket');
const side = (node: ProseMirrorNode | null | undefined) => node?.marks.find((mark) => mark.type.name === 'noteLinkBracket')?.attrs.side;

/** The range grown to take in each note link it holds part of, with both its brackets, which the screen hides. */
export function wholeLinks(doc: ProseMirrorNode, { from, to }: Range): Range {
  let $from = doc.resolve(from);
  while (inLink($from.nodeBefore) && side($from.nodeBefore) !== 'close') $from = doc.resolve($from.pos - $from.nodeBefore!.nodeSize);
  let $to = doc.resolve(to);
  while (inLink($to.nodeAfter) && side($to.nodeAfter) !== 'open') $to = doc.resolve($to.pos + $to.nodeAfter!.nodeSize);
  return { from: $from.pos, to: $to.pos };
}

// The formatting all of the range's text has, which the whole answer takes. A web link is among it only where it goes
// on past the range: one selected whole is a link the answer may leave out.
function sharedMarks(doc: ProseMirrorNode, range: Range): readonly Mark[] {
  if (range.from === range.to) return withoutSourceMarks(doc.resolve(range.from).marks());
  let shared: readonly Mark[] | null = null;
  doc.nodesBetween(range.from, range.to, (node) => {
    if (!node.isText || isBracket(node)) return;
    const marks = withoutSourceMarks(node.marks).filter((mark) => mark.type.name !== 'noteLink');
    shared = shared ? shared.filter((mark) => mark.isInSet(marks)) : marks;
  });
  const around = [...(doc.resolve(range.from).nodeBefore?.marks ?? []), ...(doc.resolve(range.to).nodeAfter?.marks ?? [])];
  return (shared ?? ([] as readonly Mark[])).filter((mark) => mark.type.name !== 'link' || mark.isInSet(around));
}

type Part = { text: string; marks: readonly Mark[] };

/** Text in the selection with formatting of its own, or a note link, which the answer may hold again. */
type Run = { text: string; parts: Part[]; brackets?: { open: readonly Mark[]; close: readonly Mark[] } };

const isLink = (run: Run) => run.brackets !== undefined || run.parts.some((part) => part.marks.some((mark) => mark.type.name === 'link'));

function runsIn(doc: ProseMirrorNode, range: Range, base: readonly Mark[]): Run[] {
  const runs: Run[] = [];
  let link: { open: readonly Mark[]; parts: Part[] } | null = null;
  let end = -1;
  doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (!node.isText) return;
    const from = Math.max(range.from, pos);
    const to = Math.min(range.to, pos + node.nodeSize);
    const text = node.text!.slice(from - pos, to - pos);
    if (isBracket(node)) {
      if (side(node) === 'open') link = { open: node.marks, parts: [] };
      else if (link?.parts.length) {
        runs.push({ text: link.parts.map((part) => part.text).join(''), parts: link.parts, brackets: { open: link.open, close: node.marks } });
      }
      if (side(node) !== 'open') link = null;
      return;
    }
    const marks = withoutSourceMarks(node.marks);
    if (link && node.marks.some((mark) => mark.type.name === 'noteLink')) {
      link.parts.push({ text, marks });
      return;
    }
    link = null;
    if (Mark.sameSet(marks, base)) return;
    const last = runs.at(-1);
    const [lastPart] = last?.parts ?? [];
    if (last && lastPart && !last.brackets && end === from && Mark.sameSet(lastPart.marks, marks)) {
      last.text += text;
      lastPart.text += text;
    } else runs.push({ text, parts: [{ text, marks }] });
    end = to;
  });
  return runs;
}

type Piece = Part & { placed?: boolean };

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

// Puts `made` in place of the first occurrence of `text` in the pieces that nothing has taken.
function place(pieces: Piece[], text: string, made: Part[]): boolean {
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

// Brackets the AI wrote around text the selection didn't link stay as written, with nothing put inside them.
function keepWritten(pieces: Piece[]) {
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]!;
    const match = piece.placed ? null : /\[\[[^\]\n]*\]\]/.exec(piece.text);
    if (!match) continue;
    pieces.splice(
      index,
      1,
      { text: piece.text.slice(0, match.index), marks: piece.marks },
      { text: match[0], marks: piece.marks, placed: true },
      { text: piece.text.slice(match.index + match[0].length), marks: piece.marks },
    );
  }
}

/**
 * The answer's lines, with the selection's note links, web links and formatting put back on the text of theirs the
 * answer keeps: the AI reads the selection as plain text and answers in it. Also the links it leaves out.
 */
function carriedOver(state: EditorState, range: Range, lines: string[], base: readonly Mark[], firstIntoCode = false) {
  const pieces = lines.map((line) => [{ text: line, marks: base }] as Piece[]);
  const runs = runsIn(state.doc, range, base);
  const made = ({ parts, brackets }: Run): Part[] =>
    brackets ? [{ text: '[[', marks: brackets.open }, ...parts, { text: ']]', marks: brackets.close }] : parts;
  // The line each run is kept on.
  const kept = new Map<Run, number>();
  const keep = (run: Run, text: string) => {
    const line = pieces.findIndex((answerLine) => place(answerLine, text, made(run)));
    if (line >= 0) kept.set(run, line);
  };
  for (const run of runs) if (run.brackets) keep(run, `[[${run.text}]]`);
  pieces.forEach(keepWritten);
  // The longest first, so a link's text inside a longer one's isn't taken from it.
  for (const run of [...runs].sort((a, b) => b.text.length - a.text.length)) if (!kept.has(run)) keep(run, run.text);
  const lost = (run: Run) => !kept.has(run) || (firstIntoCode && kept.get(run) === 0);
  const nodes = pieces.map((line) => line.filter((piece) => piece.text).map((piece) => state.schema.text(piece.text, piece.marks)));
  return { nodes, leftOut: runs.filter((run) => lost(run) && isLink(run)).map((run) => run.text) };
}

// The answer's first line goes into a code block the range starts in, which holds no links.
const startsInCode = (doc: ProseMirrorNode, range: Range) => !!doc.resolve(range.from).parent.type.spec.code;

// A range inside one code block takes the answer as the block's text.
const inCode = (doc: ProseMirrorNode, range: Range) => startsInCode(doc, range) && doc.resolve(range.from).sameParent(doc.resolve(range.to));

/** The text of each link in the range that the answer leaves out, as `applyAnswer` would put the answer in. */
export function linksLeftOut(state: EditorState, range: Range, answer: string, shape: Shape = 'text'): string[] {
  if (shape === 'list') return carriedOver(state, range, listItems(answer), []).leftOut;
  if (inCode(state.doc, range)) return [];
  return carriedOver(state, range, linesOf(answer), sharedMarks(state.doc, range), startsInCode(state.doc, range)).leftOut;
}

const paragraphs = (schema: Schema, lines: ProseMirrorNode[][]) =>
  Fragment.from(lines.map((line) => schema.nodes.paragraph!.create(null, line)));

// A marker the AI may start each line of a list with.
const LIST_MARKER = /^\s*(?:[-*+•]|\d{1,9}[.)])\s+/;

/** The answer's lines as list items, without the markers the AI wrote. */
export const listItems = (answer: string) =>
  linesOf(answer)
    .map((line) => line.replace(LIST_MARKER, '').trim())
    .filter(Boolean);

const bulletList = (state: EditorState, range: Range, answer: string) =>
  state.schema.nodes.bulletList!.create(
    null,
    carriedOver(state, range, listItems(answer), []).nodes.map((item) =>
      state.schema.nodes.listItem!.create(null, state.schema.nodes.paragraph!.create(null, item)),
    ),
  );

/** The answer as content typed over the range would be: one line as text, several as paragraphs. */
function answerSlice(state: EditorState, range: Range, answer: string): Slice {
  const { schema, doc } = state;
  if (inCode(doc, range)) return new Slice(Fragment.from(schema.text(answer.replace(/\r\n?/g, '\n'))), 0, 0);
  const { nodes } = carriedOver(state, range, linesOf(answer), sharedMarks(doc, range), startsInCode(doc, range));
  if (nodes.length === 1) return new Slice(Fragment.from(nodes[0]), 0, 0);
  return new Slice(paragraphs(schema, nodes), 1, 1);
}

const isList = (node: ProseMirrorNode) => node.type.contentMatch.defaultType?.name === 'listItem';

/**
 * Where a list goes in over the range: from the start of each block the range starts at the start of, and to the end
 * of each it ends at the end of, out to the outermost one the range covers whole, so no empty block or bare list
 * item is left around it. Inside a list, it goes in as that list's items.
 */
function listPlace({ doc }: EditorState, range: Range): Range & { inList: boolean } {
  let $from = doc.resolve(range.from);
  let $to = doc.resolve(range.to);
  const shared = () => $from.sharedDepth($to.pos);
  while ($from.depth > shared() && $from.parentOffset === 0) $from = doc.resolve($from.before());
  while ($to.depth > shared() && $to.parentOffset === $to.parent.content.size) $to = doc.resolve($to.after());
  for (let depth = shared(); depth > 0 && $from.pos === $from.start(depth) && $to.pos === $to.end(depth); depth = shared()) {
    $from = doc.resolve($from.before(depth));
    $to = doc.resolve($to.after(depth));
  }
  return { from: $from.pos, to: $to.pos, inList: $from.sameParent($to) && isList($from.parent) };
}

export type Placement = 'replace' | 'below';

/** How the answer goes in: as text, or as a bulleted list of its lines. */
export type Shape = 'text' | 'list';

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
  const { state } = editor;
  const spot = shape === 'list' && placement === 'replace' ? listPlace(state, range) : { ...range, inList: false };
  const before = placement === 'replace' ? state.doc.slice(spot.from, spot.to) : Slice.empty;
  let tr: Transaction;
  let at: Range;
  if (placement === 'replace') {
    const list = shape === 'list' ? bulletList(state, range, answer) : null;
    const slice = list ? new Slice(spot.inList ? list.content : Fragment.from(list), 0, 0) : answerSlice(state, range, answer);
    tr = state.tr.replace(spot.from, spot.to, slice);
    at = { from: tr.mapping.map(spot.from, -1), to: tr.mapping.map(spot.to, 1) };
  } else {
    const $to = state.doc.resolve(range.to);
    const after = $to.after($to.depth);
    const added = shape === 'list' ? Fragment.from(bulletList(state, range, answer)) : paragraphs(state.schema, carriedOver(state, range, linesOf(answer), []).nodes);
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
