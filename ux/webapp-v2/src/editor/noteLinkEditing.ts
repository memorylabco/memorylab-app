import { Extension, getMarkRange, type Range } from '@tiptap/core';
import type { Mark, MarkType, Node, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

type Mode = { suppressed: boolean; decorations: DecorationSet };

const modeKey = new PluginKey<Mode>('noteLinkMode');

const markOf = (node: Node | null | undefined, type: MarkType) => node?.marks.find((mark) => mark.type === type);

// The link mark on exactly one side of $pos: at a link's first or last character, not inside one.
function boundaryMark($pos: ResolvedPos, type: MarkType): Mark | undefined {
  const before = markOf($pos.nodeBefore, type);
  const after = markOf($pos.nodeAfter, type);
  return before && after ? undefined : (before ?? after);
}

// The `[[` and `]]` of the link $pos touches, from just outside its brackets to inside them.
function bracketRanges($pos: ResolvedPos, link: MarkType, bracket: MarkType) {
  const { doc } = $pos;
  const content = getMarkRange($pos, link);
  if (content) {
    return { open: getMarkRange(doc.resolve(content.from), bracket), close: getMarkRange(doc.resolve(content.to), bracket) };
  }
  const run = getMarkRange($pos, bracket);
  if (!run) return null;
  // getMarkRange looks after $pos first, so at "]][[" this takes the same run it found.
  const side = (markOf($pos.nodeAfter, bracket) ?? markOf($pos.nodeBefore, bracket))?.attrs.side;
  if (side === 'close') {
    const inner = getMarkRange(doc.resolve(run.from), link);
    return { open: inner ? getMarkRange(doc.resolve(inner.from), bracket) : undefined, close: run };
  }
  const inner = getMarkRange(doc.resolve(run.to), link);
  return { open: run, close: inner ? getMarkRange(doc.resolve(inner.to), bracket) : undefined };
}

function visibleBrackets(doc: Node, ranges: { open?: Range | void; close?: Range | void } | null) {
  const decorations = [ranges?.open, ranges?.close]
    .filter((range): range is Range => !!range)
    .map((range) => Decoration.inline(range.from, range.to, { class: 'note-link-bracket-visible' }));
  return decorations.length ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

/**
 * How note links behave while editing, as in v1: clicking one opens its note, the arrow keys step over its hidden
 * `[[` and `]]`, typing at its edge extends it, and a link that loses a bracket or its text becomes plain text.
 */
export const NoteLinkEditing = Extension.create<{ onOpen: ((noteId: string | null, text: string) => void) | null }>({
  name: 'noteLinkEditing',

  addOptions: () => ({ onOpen: null }),

  addProseMirrorPlugins() {
    const { options } = this;
    const types = (schema: { marks: Record<string, MarkType> }) => ({ link: schema.marks.noteLink!, bracket: schema.marks.noteLinkBracket! });

    // Found from the element clicked rather than the click's position, which needs no layout.
    const open = new Plugin({
      props: {
        handleDOMEvents: {
          click(_view, event) {
            const link = event.target instanceof Element ? event.target.closest('.note-link') : null;
            if (!link || !options.onOpen) return false;
            event.preventDefault();
            options.onOpen(link.getAttribute('data-note-id'), link.textContent ?? '');
            return true;
          },
        },
      },
    });

    // Leaving a link with an arrow key stops typing there from extending it, until the caret moves some other way.
    // A keystroke also sets the selection, so only a selection change that leaves the document alone ends it.
    const mode = new Plugin<Mode>({
      key: modeKey,
      state: {
        init: () => ({ suppressed: false, decorations: DecorationSet.empty }),
        apply(tr, previous, _old, state) {
          const suppressed =
            tr.getMeta(modeKey) === 'suppress' ? true : tr.selectionSet && !tr.docChanged ? false : previous.suppressed;
          const { link, bracket } = types(state.schema);
          const { selection } = state;
          if (!selection.empty) return { suppressed, decorations: DecorationSet.empty };
          return { suppressed, decorations: visibleBrackets(state.doc, bracketRanges(selection.$from, link, bracket)) };
        },
      },
      props: {
        decorations: (state) => modeKey.getState(state)?.decorations,
        handleKeyDown(view, event) {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
          if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
          const { state } = view;
          if (!state.selection.empty) return false;
          const { link, bracket } = types(state.schema);
          const $pos = state.selection.$from;
          const left = event.key === 'ArrowLeft';
          const near = left ? $pos.nodeBefore : $pos.nodeAfter;
          const far = left ? $pos.nodeAfter : $pos.nodeBefore;
          if (!markOf(near, bracket)) return false;
          // Found from inside the run being crossed, so between two links it is never the other link's.
          const run = getMarkRange(state.doc.resolve($pos.pos + (left ? -1 : 1)), bracket);
          if (!run) return false;
          const tr = state.tr.setSelection(TextSelection.near(state.doc.resolve(left ? run.from : run.to), left ? -1 : 1));
          if (markOf(far, link)) tr.setMeta(modeKey, 'suppress');
          view.dispatch(tr);
          return true;
        },
      },
    });

    const extend = new Plugin({
      props: {
        handleTextInput(view, from, to, text) {
          if (from !== to || modeKey.getState(view.state)?.suppressed) return false;
          const mark = boundaryMark(view.state.doc.resolve(from), types(view.state.schema).link);
          if (!mark) return false;
          view.dispatch(view.state.tr.insertText(text, from, to).addMark(from, from + text.length, mark));
          return true;
        },
      },
    });

    const integrity = new Plugin({
      appendTransaction(transactions, _old, state) {
        if (!transactions.some((tr) => tr.docChanged)) return null;
        const { doc } = state;
        const { link, bracket } = types(state.schema);
        const intact = (range: Range | null, text: string) => !!range && doc.textBetween(range.from, range.to) === text;
        // A range found from a link's edge can belong to the next link's bracket when this one's is gone.
        const own = (range: Range | void, side: 'open' | 'close') =>
          range && markOf(doc.resolve(range.from).nodeAfter, bracket)?.attrs.side === side ? range : null;

        const broken: { content: Range | null; open: Range | null; close: Range | null }[] = [];
        const seenLinks = new Set<number>();
        const seen = new Set<number>();
        doc.descendants((node, pos) => {
          if (!node.isText) return;
          if (markOf(node, link)) {
            const content = getMarkRange(doc.resolve(pos), link);
            if (!content || seenLinks.has(content.from)) return;
            seenLinks.add(content.from);
            const open = own(getMarkRange(doc.resolve(content.from), bracket), 'open');
            const close = own(getMarkRange(doc.resolve(content.to), bracket), 'close');
            if (!intact(open, '[[') || !intact(close, ']]')) broken.push({ content, open, close });
          } else if (markOf(node, bracket)?.attrs.side === 'open') {
            const open = getMarkRange(doc.resolve(pos), bracket, { side: 'open' });
            if (!open || seen.has(open.from)) return;
            seen.add(open.from);
            if (markOf(doc.resolve(open.to).nodeAfter, link)) return;
            broken.push({ content: null, open, close: own(getMarkRange(doc.resolve(open.to), bracket), 'close') });
          } else if (markOf(node, bracket)?.attrs.side === 'close') {
            const close = getMarkRange(doc.resolve(pos), bracket, { side: 'close' });
            if (!close || seen.has(close.from)) return;
            seen.add(close.from);
            const $close = doc.resolve(close.from);
            if (markOf($close.nodeBefore, link) || markOf($close.nodeBefore, bracket)?.attrs.side === 'open') return;
            broken.push({ content: null, open: null, close });
          }
        });
        if (!broken.length) return null;

        const tr = state.tr;
        for (const { content, open, close } of broken) {
          if (content) tr.removeMark(content.from, content.to, link);
          if (open) tr.removeMark(open.from, open.to, bracket);
          if (close) tr.removeMark(close.from, close.to, bracket);
        }
        return tr;
      },
    });

    return [open, mode, extend, integrity];
  },
});
