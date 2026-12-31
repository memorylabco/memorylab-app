import { formulasInContent } from '@memorylab/core';
import { formulaTokenizers, type FormulaPlace } from '@memorylab/core/formulas';
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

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

/**
 * Draws a note's formulas over their text, which stays in the note as it was written. The one the caret is in shows its
 * text, to be edited.
 */
export const Formulas = Extension.create({
  name: 'formulas',
  // Read before the marks and escapes markdown would find in a formula.
  markdownTokenizer: { name: 'formulaInline', level: 'inline', start: inline!.start, tokenize: (src, before) => inline!.tokenize(src, before) },
  markdownTokenName: 'formulaInline',
  parseMarkdown: (token, helpers) => helpers.createTextNode(token.raw ?? ''),

  addProseMirrorPlugins: () => [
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
        handleDOMEvents: {
          mousedown: edit,
          focus: (view) => void view.dispatch(view.state.tr.setMeta(key, { focused: true })),
          blur: (view) => void view.dispatch(view.state.tr.setMeta(key, { focused: false })),
        },
      },
    }),
  ],
});
