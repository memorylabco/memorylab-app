import { outsideCode, withCodeBlank } from './markdownCode';

export { codeIn, outsideCode, withCodeBlank } from './markdownCode';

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

export type FormulaToken = { type: 'formulaBlock' | 'formulaInline' } & Found;

type FormulaTokenizer = {
  name: FormulaToken['type'];
  level: 'block' | 'inline';
  start: (src: string) => number;
  tokenize: (src: string, before: readonly { raw?: string }[]) => FormulaToken | undefined;
};

/** Finds the formulas in markdown, for a marked extension to read each as a token that holds its TeX. */
export const formulaTokenizers = (inNote: boolean): FormulaTokenizer[] => [
  {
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
  {
    name: 'formulaInline',
    level: 'inline',
    start: (src) => src.search(/\\[[(]|\$/),
    tokenize: (src, before) => {
      // A dollar sign after a letter or a digit belongs to an amount, such as US$5.
      if (src.startsWith('$') && /[A-Za-z\d]$/.test(before[before.length - 1]?.raw ?? '')) return undefined;
      const found = formulaAt(src, inNote);
      return found && { type: 'formulaInline', ...found };
    },
  },
];

export type FormulaPlace = { from: number; to: number; tex: string; display: boolean };

/** Where the formulas in a paragraph's markdown are, by the rules a note's reader finds them by. */
export function formulasIn(text: string): FormulaPlace[] {
  if (!/\$|\\[[(]/.test(text)) return [];
  const [, inline] = formulaTokenizers(true);
  // Nothing in code starts a formula, though one can hold backticks of its own.
  const readable = withCodeBlank(text);
  const found: FormulaPlace[] = [];
  for (let at = 0; at < readable.length; ) {
    const formula = /^(?:\$|\\[[(])/.test(readable.slice(at, at + 2)) ? inline!.tokenize(text.slice(at), [{ raw: text.slice(0, at) }]) : undefined;
    if (formula) {
      found.push({ from: at, to: at + formula.raw.length, tex: formula.tex, display: formula.display });
      at += formula.raw.length;
      // An escaped character starts nothing.
    } else at += readable[at] === '\\' ? 2 : 1;
  }
  return found;
}

// What markdown starts another block at, draws as a rule, or makes a heading or a table of the line above with.
const OTHER_BLOCK = /^ {0,3}(?:[-+*](?:\s|$)|\d{1,9}[.)](?:\s|$)|#{1,6}(?:\s|$)|>|`{3}|~{3}|<|(?:[*_][ \t]*){3,}(?=\n|$)|[ \t]*[|:=-][ \t|:=-]*(?=\n|$))/;

const TABLE_RULE = /^(?=[^\n]*\|)(?=[^\n]*-)[ \t|:-]+(?=\n|$)/;

/**
 * The paragraph `src` starts with, where a formula in it has a line markdown would read as another block, such as
 * `+ y`. Undefined for any other paragraph, which markdown reads as it is.
 */
export function formulaParagraph(src: string): string | undefined {
  const [upToBlank] = /^[^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]*)*/.exec(src)!;
  if (OTHER_BLOCK.test(upToBlank)) return undefined;
  const formulas = formulasIn(upToBlank).filter(({ from, to }) => upToBlank.slice(from, to).includes('\n'));
  if (!formulas.length) return undefined;
  let guarded = false;
  let end = upToBlank.length;
  for (const { index } of upToBlank.matchAll(/\n/g)) {
    if (!OTHER_BLOCK.test(upToBlank.slice(index + 1))) continue;
    if (formulas.some(({ from, to }) => from <= index && index < to)) guarded = true;
    else {
      // A table's header is the line above its rule.
      const above = upToBlank.lastIndexOf('\n', index - 1);
      const headed = above > 0 && TABLE_RULE.test(upToBlank.slice(index + 1)) && !formulas.some(({ from, to }) => from <= above && above < to);
      end = headed ? above : index;
      break;
    }
  }
  return guarded ? upToBlank.slice(0, end) : undefined;
}

const closesItsBrackets = (tex: string) => {
  let open = 0;
  for (const character of tex) {
    if (character === '(') open += 1;
    else if (character === ')' && --open < 0) return false;
  }
  return open === 0;
};

const DELIMITER_ROW = /^[\s>]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
// A formula within one cell, which comes before one that a bar could be part of.
const IN_A_CELL = /(^|[^A-Za-z\d\\$])(\$(?![\s$|])(?:\\.|[^\\$|])*[^\s\\$|]\$)(?!\d)/g;
const IN_A_ROW = /\\\(.+?\\\)|\\\[.+?\\\]|\$\$.+?\$\$|(^|[^A-Za-z\d\\$])\$(?![\s$])(?:\\.|[^\\$])*[^\s\\$]\$(?!\d)/g;

// An amount and then the bar that ends its cell.
const isAmount = (tex: string) => /^\d[\d.,]*\s*\|/.test(tex) && tex.split('|').length % 2 === 0;

/** Where the bars in a table row's formulas are. */
function barsIn(row: string): number[] {
  const line = row.replace(IN_A_CELL, (_, before: string, formula: string) => before + ' '.repeat(formula.length));
  const bars: number[] = [];
  const pattern = new RegExp(IN_A_ROW);
  for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
    const start = match.index + (match[1]?.length ?? 0);
    const formula = line.slice(start, pattern.lastIndex);
    if (closesItsBrackets(formula.replace(/\\[()]/g, '')) && !isAmount(formula.slice(1))) {
      for (const bar of formula.matchAll(/\\.|\|/g)) if (bar[0] === '|') bars.push(start + bar.index);
    } else pattern.lastIndex = start + 1;
  }
  return bars;
}

const ONE_COLUMN = /^[\s>]*(?:\|[ \t]*:?-+:?[ \t]*\|?|:?-+:?[ \t]*\|)[ \t]*$/;
const OTHER_BLOCK_START = /^[\s>]*(?:#{1,6}(?:\s|$)|[-+*]\s|\d{1,9}[.)]\s)/;
const quotesAround = (line: string) => /^[\s>]*/.exec(line)![0].replace(/\s/g, '').length;

/** Which of the markdown's lines are in a table, where a bar ends a cell. Those of code aren't. */
export function linesInTables(markdown: string): boolean[] {
  const lines = withCodeBlank(markdown).split('\n');
  let header = -1;
  return lines.map((line, at) => {
    const next = lines[at + 1] ?? '';
    const ends = !line.replace(/^[\s>]+/, '') || (at > header + 1 && (OTHER_BLOCK_START.test(line) || quotesAround(line) !== quotesAround(lines[header] ?? '')));
    if (header >= 0 && ends) header = -1;
    if (header < 0 && line.trim() && ((line.includes('|') && next.includes('|') && DELIMITER_ROW.test(next)) || ONE_COLUMN.test(next))) header = at;
    return header >= 0;
  });
}

/** Escapes the bars in the formulas of a table's rows, where a bar otherwise ends the cell. */
export function withBarsInFormulas(markdown: string): string {
  if (!markdown.includes('|')) return markdown;
  const lines = withCodeBlank(markdown).split('\n');
  const bars: number[] = [];
  const inTables = linesInTables(markdown);
  let start = 0;
  lines.forEach((line, at) => {
    if (inTables[at]) bars.push(...barsIn(line).map((bar) => start + bar));
    start += line.length + 1;
  });
  return bars.reduceRight((text, bar) => `${text.slice(0, bar)}\\${text.slice(bar)}`, markdown);
}

/** Writes the formulas an answer puts in `\[ \]` and `\( \)` between dollar signs, which a note reads as formulas for certain. */
export const formulasForNote = (markdown: string) =>
  outsideCode(markdown, (text) =>
    text
      .replace(/\\\[([\s\S]+?)\\\]/g, (_, tex: string) => `$$${tex}$$`)
      .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex: string) => `$${tex.trim().replace(/\s*\n\s*/g, ' ')}$`),
  );

const blank = (text: string) => ' '.repeat(text.length);

/** Where a formula between single dollar signs has begun on the last line, which money such as $5 has not. */
function dollarBegun(masked: string): number {
  const line = masked.lastIndexOf('\n') + 1;
  for (const { index } of masked.slice(line).matchAll(/\$/g)) {
    const tex = masked.slice(line + index + 1);
    if (/[A-Za-z\d\\$]$/.test(masked.slice(line, line + index)) || /^[\s$]/.test(tex) || tex.includes('$') || isProse(tex)) continue;
    if (/^\d/.test(tex) ? /[\\^_=]/.test(tex) : tex) return line + index;
  }
  return -1;
}

/** An answer still being written, without a formula or a table's row that has only begun. */
export function withoutBegun(markdown: string): string {
  const masked = withCodeBlank(markdown)
    .replace(/\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$\$[\s\S]+?\$\$/g, blank)
    .replace(/\$(?![\s$])(?:\\.|[^\\$\n])*[^\s\\$]\$(?!\d)/g, (found) => (isProse(found.slice(1, -1)) ? found : blank(found)));
  // A formula has no blank line in it, so an opening left behind by one stays as text.
  const begun = /(?:\\[[(]|\$\$)(?:(?!\n\s*\n)[\s\S])*$|\\$|(?:^|\n)[ \t]*\|[^\n]*(?:\n[ \t]*[|:-][\s:|-]*)?$/.exec(masked)?.index ?? -1;
  const dollar = dollarBegun(masked);
  const cut = [begun, dollar].filter((at) => at >= 0);
  return cut.length ? markdown.slice(0, Math.min(...cut)) : markdown;
}
