import { formulaTokenizers } from '@memorylab/core/formulas';
import { Extension } from '@tiptap/core';

/** Reads the formulas in markdown as `formula` nodes, which hold their TeX. */
export const formulaExtensions = (inNote: boolean) =>
  formulaTokenizers(inNote).map(({ name, level, start, tokenize }) =>
    Extension.create({
      name,
      markdownTokenizer: { name, level, start, tokenize },
      parseMarkdown: (token) => ({ type: 'formula', attrs: { tex: token.tex, display: token.display } }),
    }),
  );
