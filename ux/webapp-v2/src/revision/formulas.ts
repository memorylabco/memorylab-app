import { Extension } from '@tiptap/core';

import { codeIn, outsideCode } from './code';

type Found = { raw: string; tex: string; display: boolean };

const DISPLAY = /^(?:\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$)/;
const IN_LINE = /^(?:\\\(([\s\S]+?)\\\)|\$(?![\s$])((?:\\.|[^\\$\n])+)\$(?!\d))/;
const COMMAND = /(?:^|[^\\])\\[A-Za-z]/;

// Words side by side, outside a formula's own commands, or a word after a number, are a sentence between two amounts of money.
const isProse = (tex: string) => /[A-Za-z]{3,}\s+[A-Za-z]{2,}|^\d[\d.,]*[\s,]+[A-Za-z]{2,}/.test(tex.replace(/\\(?:text\w*|mathrm|operatorname)\s*\{[^}]*\}|\\[A-Za-z]+/g, ''));

/** The formula `src` starts with. A note escapes brackets its writer typed as `\[` and `\(`, so there only a command makes them a formula. */
function formulaAt(src: string, inNote: boolean): Found | undefined {
  const display = DISPLAY.exec(src);
  const match = display ?? IN_LINE.exec(src);
  if (!match) return undefined;
  const [raw, bracketed, dollars] = match;
  const tex = (bracketed ?? dollars)!;
  if (!tex.trim()) return undefined;
  if (bracketed !== undefined ? inNote && !COMMAND.test(tex) : isProse(tex) || (!display && /\s$/.test(tex))) return undefined;
  return { raw, tex: tex.trim(), display: display !== null };
}

const BLOCK = /^( {0,3})(?=\\\[|\$\$)/;

function formulaBlockAt(src: string, inNote: boolean): Found | undefined {
  const [, indent] = BLOCK.exec(src) ?? [];
  if (indent === undefined) return undefined;
  const found = formulaAt(src.slice(indent.length), inNote);
  const after = found && /^[ \t]*(?:\n|$)/.exec(src.slice(indent.length + found.raw.length));
  return after ? { ...found, raw: indent + found.raw + after[0] } : undefined;
}

/** Reads the formulas in markdown as `formula` nodes, which hold their TeX. */
export const formulaExtensions = (inNote: boolean) => [
  Extension.create({
    name: 'formulaBlock',
    markdownTokenizer: {
      name: 'formulaBlock',
      level: 'block',
      // Marked ends a paragraph here, so it names only a line that is a formula.
      start: (src) => {
        for (const line of src.matchAll(/\n(?= {0,3}(?:\\\[|\$\$))/g)) if (formulaBlockAt(src.slice(line.index + 1), inNote)) return line.index + 1;
        return -1;
      },
      tokenize: (src) => {
        const found = formulaBlockAt(src, inNote);
        return found && { type: 'formulaBlock', ...found };
      },
    },
    parseMarkdown: (token) => ({ type: 'formula', attrs: { tex: token.tex, display: true } }),
  }),
  Extension.create({
    name: 'formulaInline',
    markdownTokenizer: {
      name: 'formulaInline',
      level: 'inline',
      start: (src) => src.search(/\\[[(]|\$/),
      tokenize: (src, tokens) => {
        // A dollar sign after a letter or a digit belongs to an amount, such as US$5.
        if (src.startsWith('$') && /[A-Za-z\d]$/.test(tokens.at(-1)?.raw ?? '')) return undefined;
        const found = formulaAt(src, inNote);
        return found && { type: 'formulaInline', ...found };
      },
    },
    parseMarkdown: (token) => ({ type: 'formula', attrs: { tex: token.tex, display: token.display } }),
  }),
];

const closesItsBrackets = (tex: string) => {
  let open = 0;
  for (const character of tex) {
    if (character === '(') open += 1;
    else if (character === ')' && --open < 0) return false;
  }
  return open === 0;
};

/** Escapes the bars in the formulas of a table's rows, where a bar otherwise ends the cell. */
export const withBarsInFormulas = (markdown: string) =>
  outsideCode(markdown, (text) =>
    text.replace(/^[ \t]*\|.*$/gm, (row) =>
      row.replace(/\\\(.+?\\\)|\\\[.+?\\\]|\$\$.+?\$\$|(^|[^A-Za-z\d\\$])\$(?![\s$])(?:\\.|[^\\$])*[^\s\\$]\$(?!\d)/g, (found: string, before = '') => {
        const formula = found.slice(before.length);
        const whole = closesItsBrackets(formula.replace(/\\[()]/g, ''));
        return before + (whole ? formula.replace(/(\\.)|\|/g, (_, escaped?: string) => escaped ?? '\\|') : formula);
      }),
    ),
  );

/** Writes the formulas an answer puts in `\[ \]` and `\( \)` between dollar signs, which a note reads as formulas for certain. */
export const formulasForNote = (markdown: string) =>
  outsideCode(markdown, (text) =>
    text
      .replace(/\\\[([\s\S]+?)\\\]/g, (_, tex: string) => `$$${tex}$$`)
      .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex: string) => `$${tex.trim().replace(/\s*\n\s*/g, ' ')}$`),
  );

/** An answer still being written, without a formula or a table's row that has only begun. */
export function withoutBegun(markdown: string): string {
  const blank = (text: string) => ' '.repeat(text.length);
  let masked = markdown;
  for (const [start, end] of codeIn(markdown)) masked = masked.slice(0, start) + blank(masked.slice(start, end)) + masked.slice(end);
  masked = masked.replace(/\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$\$[\s\S]+?\$\$/g, blank);
  // A formula has no blank line in it, so an opening left behind by one stays as text.
  const begun = /(?:\\[[(]|\$\$)(?:(?!\n\s*\n)[\s\S])*$|\\$|(?:^|\n)[ \t]*\|[^\n]*(?:\n[ \t]*[|:-][\s:|-]*)?$/.exec(masked);
  return begun ? markdown.slice(0, begun.index) : markdown;
}
