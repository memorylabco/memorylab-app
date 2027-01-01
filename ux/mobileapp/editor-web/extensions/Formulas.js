import { formulaParagraph, formulaTokenizers } from '@memorylab/core/formulas';
import { pastedFormulas } from '@memorylab/core/pastedFormulas';
import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { restoreNoteLinks } from './custom';
import { OWN_PARAGRAPH } from './MarkupAsText';

const [, inline] = formulaTokenizers(true);

const PARAGRAPH = /^[^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]*)*/;
// The spans toNoteEditorContent writes for note links, which would be read as the tags that start another block.
const NOTE_LINK_TAG = /<(?=span (?:class="note-link-bracket"|data-note-id=)|\/span>)/g;

// Keeps a paragraph whole where a line of its formula would start a list, a heading or a quote.
const FormulaParagraph = Extension.create({
  name: 'formulaParagraph',
  markdownTokenizer: {
    name: 'formulaParagraph',
    level: 'block',
    // Marked ends a paragraph where a block tokenizer could start.
    start: () => -1,
    tokenize: (src, _tokens, helper) => {
      const found = formulaParagraph(PARAGRAPH.exec(src)[0].replace(NOTE_LINK_TAG, '['));
      if (found === undefined) return undefined;
      const text = src.slice(0, found.length);
      return { type: OWN_PARAGRAPH, raw: text, text, tokens: helper.inlineTokens(text) };
    },
  },
});

/** Shows a formula as its text, with nothing in it read as markdown, and keeps one pasted over several lines whole. */
export const Formulas = Extension.create({
  name: 'formulas',
  addExtensions: () => [FormulaParagraph],
  markdownTokenizer: { name: 'formulaInline', level: 'inline', start: inline.start, tokenize: (src, before) => inline.tokenize(src, before) },
  markdownTokenName: 'formulaInline',
  parseMarkdown: (token, helpers) => helpers.createTextNode(restoreNoteLinks(token.raw)),
  addProseMirrorPlugins: () => [new Plugin({ props: pastedFormulas })],
});
