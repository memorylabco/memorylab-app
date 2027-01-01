import { formulaParagraph, formulaTokenizers } from '@memorylab/core/formulas';
import { Extension } from '@tiptap/core';
import { restoreNoteLinks } from './custom';
import { OWN_PARAGRAPH } from './MarkupAsText';

const [, inline] = formulaTokenizers(true);

// Keeps a paragraph whole where a line of its formula would start a list, a heading or a quote.
const FormulaParagraph = Extension.create({
  name: 'formulaParagraph',
  markdownTokenizer: {
    name: 'formulaParagraph',
    level: 'block',
    // Marked ends a paragraph where a block tokenizer could start.
    start: () => -1,
    tokenize: (src, _tokens, helper) => {
      const text = formulaParagraph(src);
      return text === undefined ? undefined : { type: OWN_PARAGRAPH, raw: text, text, tokens: helper.inlineTokens(text) };
    },
  },
});

/** Shows a formula as its text, with nothing in it read as markdown. */
export const Formulas = Extension.create({
  name: 'formulas',
  addExtensions: () => [FormulaParagraph],
  markdownTokenizer: { name: 'formulaInline', level: 'inline', start: inline.start, tokenize: (src, before) => inline.tokenize(src, before) },
  markdownTokenName: 'formulaInline',
  parseMarkdown: (token, helpers) => helpers.createTextNode(restoreNoteLinks(token.raw)),
});
