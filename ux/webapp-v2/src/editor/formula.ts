import { formulasInContent } from '@memorylab/core';
import { formulaParagraph, formulaTokenizers, type FormulaPlace } from '@memorylab/core/formulas';
import { pastedFormulas } from '@memorylab/core/pastedFormulas';
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorProps, type EditorView } from '@tiptap/pm/view';

import { ownParagraph } from './ownParagraph';

type Tex = typeof import('../revision/tex');

let tex: Tex | undefined;
let loading: Promise<Tex> | undefined;

// KaTeX is large, so it loads with the first formula shown.
const loadTex = () =>
  (loading ??= import('../revision/tex').then(
    (loaded) => (tex = loaded),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  ));

const drawings = new Map<string, string | null>();

// The formula as KaTeX draws it, or null where it can't read it.
function drawing({ tex: source, display }: FormulaPlace): string | null {
  const key = `${display ? 'block' : 'line'} ${source}`;
  if (!drawings.has(key)) {
    let html: string | null = null;
    try {
      html = tex!.texHtml(source, display);
    } catch {
      // It stays as its source.
    }
    drawings.set(key, html);
  }
  return drawings.get(key)!;
}

const found = new WeakMap<ProseMirrorNode, FormulaPlace[]>();

function formulasOf(block: ProseMirrorNode): FormulaPlace[] {
  let places = found.get(block);
  if (!places) found.set(block, (places = formulasInContent(block.toJSON().content)));
  return places;
}

function eachFormula(state: EditorState, visit: (from: number, to: number, formula: FormulaPlace, block: ProseMirrorNode) => void) {
  state.doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    if (!block.type.spec.code) for (const formula of formulasOf(block)) visit(pos + 1 + formula.from, pos + 1 + formula.to, formula, block);
    return false;
  });
}

type Shown = { focused: boolean; decorations: DecorationSet; waiting: boolean };

const key = new PluginKey<Shown>('formulas');

// Every formula drawn over its text, but the one the caret is in, or whose text is being selected.
function show(state: EditorState, focused: boolean): Shown {
  const decorations: Decoration[] = [];
  let waiting = false;
  eachFormula(state, (from, to, formula, block) => {
    if (!tex) {
      waiting = true;
      return;
    }
    if (focused && state.selection.from >= from && state.selection.to <= to) return;
    const html = drawing(formula);
    if (html === null) return;
    const alone = formula.display && block.textContent.trim().length === formula.to - formula.from;
    decorations.push(
      Decoration.widget(
        from,
        () => {
          const place = document.createElement('span');
          place.className = alone ? 'note-formula note-formula-block' : 'note-formula';
          // KaTeX escapes the TeX's own text, and `trust` is off, so this holds only its markup.
          place.innerHTML = html;
          return place;
        },
        { key: `${alone} ${html}`, side: -1, formula: { from, to } },
      ),
      Decoration.inline(from, to, { class: 'note-formula-source' }),
    );
  });
  return { focused, decorations: DecorationSet.create(state.doc, decorations), waiting };
}

// Puts the caret in the formula, which then shows its source, at the end nearer to where it was clicked.
function edit(view: EditorView, event: MouseEvent): boolean {
  const place = (event.target as Element | null)?.closest?.('.note-formula');
  if (!place || event.button !== 0) return false;
  const at = view.posAtDOM(place, 0);
  let caret: number | null = null;
  eachFormula(view.state, (from, to) => {
    if (from !== at) return;
    const { left, right } = place.getBoundingClientRect();
    caret = event.clientX > (left + right) / 2 ? to - 1 : from + 1;
  });
  if (caret === null) return false;
  event.preventDefault();
  view.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));
  return true;
}

const [, inline] = formulaTokenizers(true);

// Keeps a paragraph whole where a line of its formula would start a list, a heading or a quote.
const FormulaParagraph = Extension.create({
  name: 'formulaParagraph',
  markdownTokenizer: {
    name: 'formulaParagraph',
    level: 'block',
    // Marked ends a paragraph where a block tokenizer could start.
    start: () => -1,
    tokenize: (src, _tokens, lexer) => {
      const text = formulaParagraph(src);
      return text === undefined ? undefined : { type: ownParagraph, raw: text, text, tokens: lexer.inlineTokens(text) };
    },
  },
});

// Where the arrow keys next put the caret, if a formula that hides its text is there: a browser passes over it.
function reach(view: EditorView, by: 1 | -1, across: boolean): boolean {
  // The browser tells the editor where a click put the caret in a task of its own, which this key can come before.
  view.dom.ownerDocument.dispatchEvent(new Event('selectionchange'));
  const { doc, selection } = view.state;
  if (!(selection instanceof TextSelection) || !selection.$cursor) return false;
  const { $cursor } = selection;
  const leaves = across ? view.endOfTextblock(by > 0 ? 'down' : 'up') : $cursor.parentOffset === (by > 0 ? $cursor.parent.content.size : 0);
  if (!leaves) return false;
  const next = Selection.findFrom(doc.resolve(by > 0 ? $cursor.after() : $cursor.before()), by, true);
  if (!next) return false;
  const block = next.$from.parent;
  const start = next.$from.start();
  const formulas = formulasOf(block);
  const drawn = by > 0 ? formulas[0] : formulas[formulas.length - 1];
  const at = by > 0 ? 0 : block.content.size;
  if (!drawn || (by > 0 ? drawn.from : drawn.to) !== at) return false;
  // Up and down, the browser finds its own way to a line that shows any text.
  if (across && formulas.reduce((left, { from, to }) => left - (to - from), block.textContent.replace(/\s/g, ' ').length) > 0) return false;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, start + at)).scrollIntoView());
  return true;
}

/**
 * Draws a note's formulas over their text, which stays in the note as it was written. The one the caret is in shows its
 * text, to be edited.
 */
export const Formulas = Extension.create({
  name: 'formulas',
  addExtensions: () => [FormulaParagraph],
  // Read before the marks and escapes markdown would find in a formula.
  markdownTokenizer: { name: 'formulaInline', level: 'inline', start: inline!.start, tokenize: (src, before) => inline!.tokenize(src, before) },
  markdownTokenName: 'formulaInline',
  parseMarkdown: (token, helpers) => helpers.createTextNode(token.raw ?? ''),

  addProseMirrorPlugins: () => [
    // TipTap types no result that leaves the text to ProseMirror.
    new Plugin({ props: pastedFormulas as EditorProps }),
    new Plugin<Shown>({
      key,
      state: {
        init: (_config, state) => show(state, false),
        apply(tr, shown, _old, state) {
          const change = tr.getMeta(key) as { focused?: boolean } | undefined;
          if (!change && !tr.docChanged && !tr.selectionSet) return shown;
          return show(state, change?.focused ?? shown.focused);
        },
      },
      view: (view) => {
        let asked = false;
        const look = () => {
          if (asked || view.isDestroyed || !key.getState(view.state)?.waiting) return;
          asked = true;
          loadTex().then(
            () => !view.isDestroyed && view.dispatch(view.state.tr.setMeta(key, {})),
            () => (asked = false),
          );
        };
        look();
        return { update: look };
      },
      props: {
        decorations: (state) => key.getState(state)?.decorations,
        handleKeyDown: (view, event) => {
          if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return false;
          if (event.key === 'ArrowRight') return reach(view, 1, false);
          if (event.key === 'ArrowLeft') return reach(view, -1, false);
          if (event.key === 'ArrowDown') return reach(view, 1, true);
          return event.key === 'ArrowUp' && reach(view, -1, true);
        },
        handleDOMEvents: {
          mousedown: edit,
          focus: (view) => void view.dispatch(view.state.tr.setMeta(key, { focused: true })),
          blur: (view) => void view.dispatch(view.state.tr.setMeta(key, { focused: false })),
        },
      },
    }),
  ],
});
