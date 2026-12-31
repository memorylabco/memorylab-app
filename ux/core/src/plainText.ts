import { formulaTokenizers, withBarsInFormulas, withoutBegun } from './formulas';
import { tableCells, tableLength } from './noteMarkdown';

type Options = {
  /**
   * The markdown was cut at a length, so a link, an escape or a mark near its end may have lost its other half. A
   * single `*`, `_` or backtick with no other half stays, as it may be ordinary text.
   */
  cut?: boolean;
};

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const PLAIN = /[^\\`<[\]!*_~+$\n]+/y;
const AUTOLINK = /<([A-Za-z][A-Za-z\d+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/y;
const TAG = /<(?:[A-Za-z][\w-]*(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?|\/[A-Za-z][\w-]*\s*|!--[\s\S]*?--)>/y;
const ADDRESS_START = /(?:^|[^A-Za-z\d])(?:https?:\/\/|www\.)[^\s]*$/;
const ADDRESS_REST = /[^\s\\<*`~[\])]+/y;
const TARGET = /\(\s*(?:<(?:\\.|[^\\<>\n])*>|(?:\\.|[^\s\\()]|\((?:\\.|[^\s\\()])*\))*)(?:\s+(?:"(?:\\.|[^\\"])*"|'(?:\\.|[^\\'])*'|\((?:\\.|[^\\()])*\)))?\s*\)/y;
const CUT_TARGET = /\((?:<[^>\n]*|[^\s)]*(?:\s+["'(][^\n]*)?)$/y;

const UNDERLINED = /\+\+([\s\S]+?)\+\+/y;
const REFERENCE = /\[([^[\]]*)\]/y;
const BACKTICKS = /`+/y;

function closingBackticks(text: string, from: number, length: number): number | undefined {
  for (const match of text.slice(from).matchAll(/`+/g)) if (match[0].length === length) return from + match.index!;
  return undefined;
}

const at = (pattern: RegExp, text: string, index: number) => {
  pattern.lastIndex = index;
  return pattern.exec(text);
};

const characterAt = (text: string, index: number) => (index >= 0 && index < text.length ? String.fromCodePoint(text.codePointAt(index)!) : '');
const characterBefore = (text: string, index: number) => characterAt(text, /[\uDC00-\uDFFF]/.test(text[index - 1] ?? '') ? index - 2 : index - 1);

/** The name a note link holds between its brackets, or undefined where the editor reads no link. */
function linkedName(body: string): string | undefined {
  const bar = body.indexOf('|');
  if (bar === -1) return body || undefined;
  return bar > 0 && bar < body.length - 1 ? body.slice(bar + 1) : undefined;
}

const [, formulaInline] = formulaTokenizers(true);

const oneLine = (tex: string) => tex.replace(/\s*\n\s*/g, ' ');

const blanks = (text: string) => ' '.repeat(text.length);
const CLOSED = /(`+)(?!`).*?[^`]\1(?!`)|\\\[.+?\\\]|\\\(.+?\\\)|\$\$.+?\$\$/g;
const OPENED = /(?:^|[^\\])(?:\\\\)*(\$\$|\\\[|\\\()/;
const CLOSER: Record<string, string> = { $$: '$$', '\\[': '\\]', '\\(': '\\)' };

/** Where a formula opens on the line and doesn't close, and what would close it. */
function opened(line: string): { at: number; closer: string } | undefined {
  const match = OPENED.exec(line.replace(CLOSED, blanks));
  return match ? { at: match.index + match[0].length - match[1]!.length, closer: CLOSER[match[1]!]! } : undefined;
}

// What ends a table's rows, besides a blank line.
const OTHER_BLOCK = /^(?: {4}| {0,3}(?:[-+*](?:\s|$)|\d{1,9}[.)](?:\s|$)|#{1,6}(?:\s|$)|>|`{3}|~{3}|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$))/;
// Markdown would end a cell at the bar in a note's link, but the link's id is never shown.
const LINK_BAR = /(\[\[[^[\]|\\]+)\|(?=[^[\]|]+(?:\]\]|\]?$))/g;

const indentOf = (line: string) => line.length - line.trimStart().length;

/** The formula at the index, and how long it is with its marks. */
function formulaAt(text: string, index: number, cut: boolean): { tex: string; length: number } | undefined {
  const before = characterBefore(text, index);
  const rest = text.slice(index);
  const found = formulaInline!.tokenize(rest, [{ raw: before }]);
  if (found) return { tex: oneLine(found.tex), length: found.raw.length };
  if (!cut || rest[0] !== '$' || /[A-Za-z\d]/.test(before) || withoutBegun(rest) !== '') return undefined;
  return { tex: oneLine(rest.replace(/^\$\$?/, '')).trim(), length: rest.length };
}

type Run = { char: string; piece: number; count: number; length: number; opens: boolean; closes: boolean };

const isSpace = (char: string) => char === '' || /\s/.test(char);
const isPunctuation = (char: string) => /[\p{P}\p{S}]/u.test(char);

/** Whether a run of `*`, `_` or `~` between two characters can open formatting, and close it. */
function sides(char: string, before: string, after: string) {
  if (char === '~') return { opens: !isSpace(after), closes: !isSpace(before) };
  const left = !isSpace(after) && (!isPunctuation(after) || isSpace(before) || isPunctuation(before));
  const right = !isSpace(before) && (!isPunctuation(before) || isSpace(after) || isPunctuation(after));
  if (char !== '_') return { opens: left, closes: right };
  return { opens: left && (!right || isPunctuation(before)), closes: right && (!left || isPunctuation(after)) };
}

const canPair = (opener: Run, closer: Run) => {
  if (opener.char !== closer.char || !opener.opens || opener.count === 0) return false;
  if (opener.char === '~') return opener.count === closer.count;
  const eitherWay = opener.closes || closer.opens;
  return !(eitherWay && (opener.length + closer.length) % 3 === 0 && (opener.length % 3 !== 0 || closer.length % 3 !== 0));
};

/** Takes away the marks that pair up, as markdown pairs them, leaving the rest as text. */
function pair(runs: Run[]) {
  for (let index = 0; index < runs.length; index += 1) {
    const closer = runs[index]!;
    while (closer.closes && closer.count > 0) {
      let start = index - 1;
      while (start >= 0 && !canPair(runs[start]!, closer)) start -= 1;
      if (start < 0) break;
      const opener = runs[start]!;
      const used = closer.char === '~' ? closer.count : Math.min(opener.count, closer.count, 2);
      opener.count -= used;
      closer.count -= used;
      // A mark left open inside the pair can't close outside it.
      for (const inside of runs.slice(start + 1, index)) inside.opens = false;
    }
  }
}

const linkName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** How much follows a link's closing bracket: its address, the name the note defines it by, or nothing where its text is that name. */
function targetLength(text: string, index: number, name: string, links: ReadonlySet<string>, cut: boolean): number | undefined {
  const address = at(TARGET, text, index) ?? (cut ? at(CUT_TARGET, text, index) : null);
  if (address) return address[0].length;
  const reference = at(REFERENCE, text, index);
  if (reference) return links.has(linkName(reference[1] || name)) ? reference[0].length : undefined;
  return links.has(linkName(name)) && text[index] !== ':' ? 0 : undefined;
}

/** A block's text without its inline marks. A line broken by hand stays broken. */
function inline(text: string, links: ReadonlySet<string>, cut: boolean): string {
  const pieces: string[] = [];
  const runs: Run[] = [];
  const brackets: { piece: number; runs: number; index: number }[] = [];
  let index = 0;
  let bracket = -1;
  let underlining = false;

  // Looked for again only once passed, so a run of [[ isn't read to its end from each one.
  const closingBracket = () => {
    if (bracket !== Infinity && bracket < index) {
      const found = text.indexOf(']', index);
      bracket = found === -1 ? Infinity : found;
    }
    return bracket;
  };

  /** The note link at the index, its name shown and how long it is. Where the cut took its name, the name is empty. */
  const noteLink = (): { name: string; length: number; cut: boolean } | undefined => {
    if (!text.startsWith('[[', index)) return undefined;
    const close = closingBracket();
    if (text[close + 1] === ']') {
      const name = linkedName(text.slice(index + 2, close));
      return name === undefined ? undefined : { name, length: close + 2 - index, cut: false };
    }
    if (!cut || close < text.length - 1) return undefined;
    const body = text.slice(index + 2, close);
    return { name: body.includes('|') ? (linkedName(body) ?? '') : '', length: text.length - index, cut: true };
  };

  const take = (piece: string, length: number) => {
    pieces.push(piece);
    index += length;
  };

  while (index < text.length) {
    const char = text[index]!;
    const next = text[index + 1] ?? '';
    let match: RegExpExecArray | null;
    let link: ReturnType<typeof noteLink>;
    let formula: ReturnType<typeof formulaAt>;

    if ((char === '$' || (char === '\\' && (next === '(' || next === '['))) && (formula = formulaAt(text, index, cut))) {
      take(formula.tex, formula.length);
    } else if (char === '\\') {
      if (next === '\n') take('\n', 2);
      else if (ESCAPABLE.test(next)) take(next, 2);
      else take(cut && next === '' ? '' : char, 1);
    } else if (char === '\n') {
      const broken = / {2,}$/.test(pieces[pieces.length - 1] ?? '');
      take(broken ? '\n' : ' ', 1);
    } else if (char === '`') {
      const marks = at(BACKTICKS, text, index)![0];
      const close = closingBackticks(text, index + marks.length, marks.length);
      if (close === undefined) take(marks, marks.length);
      else take(text.slice(index + marks.length, close).replace(/\n/g, ' '), close + marks.length - index);
    } else if (char === '<') {
      if ((match = at(AUTOLINK, text, index))) take(match[1]!, match[0].length);
      else if ((match = at(TAG, text, index))) take(match[0], match[0].length);
      else take(char, 1);
    } else if (char === '[' && (link = noteLink())) {
      take(inline(link.name, links, link.cut), link.length);
    } else if (char === '[' || (char === '!' && next === '[' && text[index + 2] !== '[')) {
      const mark = char === '!' ? '![' : '[';
      brackets.push({ piece: pieces.length, runs: runs.length, index: index + mark.length });
      take(mark, mark.length);
    } else if (char === ']') {
      const open = brackets.pop();
      const length = open && targetLength(text, index + 1, text.slice(open.index, index), links, cut);
      if (open && length !== undefined) {
        pieces[open.piece] = '';
        pair(runs.slice(open.runs));
        for (const run of runs.splice(open.runs)) pieces[run.piece] = run.char.repeat(run.count);
        take('', 1 + length);
      } else take(char, 1);
    } else if (char === '+') {
      if ((match = at(UNDERLINED, text, index))) take(inline(match[1]!, links, false), match[0].length);
      else if (cut && next === '+' && isSpace(characterBefore(text, index)) && !isSpace(text[index + 2] ?? '')) {
        take('', 2);
        underlining = true;
      } else take(underlining && next === '' ? '' : char, 1);
    } else if (char === '*' || char === '_' || char === '~') {
      let end = index + 1;
      while (text[end] === char) end += 1;
      const length = end - index;
      if (char === '~' && length > 2) take(char.repeat(length), length);
      else {
        const run = { char, piece: pieces.length, count: length, length, ...sides(char, characterBefore(text, index), characterAt(text, end)) };
        if (cut && end === text.length) run.count = 0;
        runs.push(run);
        take('', length);
      }
    } else if (char === '!' || char === '$') {
      take(char, 1);
    } else {
      const plain = at(PLAIN, text, index)![0];
      take(plain, plain.length);
      // An address keeps its underscores.
      if (ADDRESS_START.test(plain) && (match = at(ADDRESS_REST, text, index))) {
        const rest = match[0].replace(/[_+]+$/, '');
        take(rest, rest.length);
      }
    }
  }

  const unclosed = new Set(runs.filter((run) => run.length > 1 && run.opens && !run.closes));
  pair(runs);
  for (const run of runs) pieces[run.piece] = cut && unclosed.has(run) ? '' : run.char.repeat(run.count);

  return pieces
    .join('')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/;
const FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;
const QUOTE = /^\s*>\s?/;
const ITEM = /^\s*(?:[-*+]|(\d{1,9})[.)])(?:\s+|$)(?:\[[ xX]\](?:\s+|$))?/;
const HEADING = /^\s*#{1,6}(?:\s+|$)/;
const DEFINITION = /^[\s>]*\[((?:\\.|[^[\]\\])+)\]:\s*(?:<[^<>\n]*>|[^\s<]\S*)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t]*$/gm;
const INDENTED = /^(?: {4}|\t)/;

/**
 * A note's markdown as the text its own screen shows, one line for each block or row of a table, and without the
 * marks. It reads markdown as the editor does: formatting, links to notes and pages, and every character the editor
 * escapes. A formula is its TeX.
 */
export function plainText(markdown: string, { cut = false }: Options = {}): string {
  const links = new Set([...markdown.matchAll(DEFINITION)].map((match) => linkName(match[1]!)));
  const lines: string[] = [];
  let block: string[] = [];
  let quoted = false;
  let inList = false;
  let fence: { marks: string; quotes: number } | undefined;

  const end = (last = false) => {
    const text = block.length > 0 ? inline(block.join('\n'), links, cut && last) : '';
    if (text) lines.push(text);
    block = [];
  };

  const sources = markdown.split('\n');
  /** A line without the quotes the line above it is in, or undefined where the block above ends. */
  const lineAt = (number: number, quotes: number) => {
    let line = sources[number];
    for (let quote = 0; line !== undefined && quote < quotes; quote += 1) line = line.replace(QUOTE, '');
    return line?.trim() ? line : undefined;
  };

  /** The table whose header is this line: its rows of cells, and how many lines it is. */
  const tableFrom = (number: number, line: string, quotes: number) => {
    const under = lineAt(number + 1, quotes);
    if (!under?.includes('-') || !(under.includes('|') || line.includes('|'))) return undefined;
    // The cut can fall in the row of dashes.
    const cutThere = cut && number + 2 === sources.length && line.includes('|') && /^[\s|:-]*$/.test(under);
    if (!cutThere && tableLength([line, under], 0) === 0) return undefined;
    const indent = quotes > 0 ? indentOf(line) : sources[number]!.length - line.trimStart().length;
    const rows = [line, under];
    for (let row = lineAt(number + 2, quotes); row !== undefined; row = lineAt(number + rows.length, quotes)) {
      if (OTHER_BLOCK.test(row.slice(Math.min(indent, indentOf(row))))) break;
      rows.push(row);
    }
    return {
      rows: tableCells(withBarsInFormulas(rows.map((row) => row.replace(LINK_BAR, '$1\\|')).join('\n'))),
      length: rows.length,
      last: number + rows.length === sources.length,
    };
  };

  // Up to which line each closing mark was looked for and not found.
  const unclosed = new Map<string, number>();

  /** This line, and those below it that a formula it opens goes on to. */
  const formulaFrom = (number: number, line: string, quotes: number): string[] => {
    const open = /\$\$|\\[[(]/.test(line) ? opened(line) : undefined;
    if (!open || (unclosed.get(open.closer) ?? -1) > number) return [line];
    const rows = [line];
    for (let row = lineAt(number + 1, quotes); row !== undefined; row = lineAt(number + rows.length, quotes)) {
      rows.push(row);
      if (!row.includes(open.closer)) continue;
      const found = formulaInline!.tokenize(rows.join('\n').slice(open.at), [{ raw: line.slice(0, open.at) }]);
      return found?.raw.includes('\n') ? rows : [line];
    }
    if (cut && number + rows.length === sources.length) return rows;
    unclosed.set(open.closer, number + rows.length);
    return [line];
  };

  for (let number = 0; number < sources.length; number += 1) {
    const source = sources[number]!;
    let line = source;
    if (fence) {
      for (let quotes = 0; quotes < fence.quotes; quotes += 1) line = line.replace(QUOTE, '');
      const close = line.trim();
      if (close.length >= fence.marks.length && close === fence.marks[0]!.repeat(close.length)) fence = undefined;
      else lines.push(line);
      continue;
    }
    if (!line.trim()) {
      end();
      quoted = false;
      continue;
    }
    if (block.length > 0 && UNDERLINE.test(line)) {
      end();
      continue;
    }

    let quotes = 0;
    for (;;) {
      if (RULE.test(line)) break;
      const quote = QUOTE.exec(line);
      if (quote) {
        if (!quoted) end();
        quoted = true;
        quotes += 1;
        line = line.slice(quote[0].length);
        continue;
      }
      if (block.length === 0 && !inList && INDENTED.test(line)) break;
      const item = ITEM.exec(line);
      // Only a list from 1 can start in the middle of a paragraph.
      if (!item || (block.length > 0 && !inList && item[1] !== undefined && item[1] !== '1')) break;
      end();
      inList = true;
      line = line.slice(item[0].length);
    }

    if (RULE.test(line)) {
      end();
      continue;
    }
    if (!line.trim()) {
      if (quotes > 0) end();
      continue;
    }
    const opened = FENCE.exec(line);
    if (opened) {
      end();
      fence = { marks: opened[1]!, quotes };
      continue;
    }
    if (HEADING.test(line)) {
      end();
      block = [line.replace(HEADING, '').replace(/(?:^|\s+)#+\s*$/, '')];
      end(number === sources.length - 1);
      continue;
    }
    if (block.length === 0) {
      if (line === source && !/^\s/.test(line)) inList = false;
      if (!inList && INDENTED.test(line)) {
        lines.push(line.trim());
        continue;
      }
    }
    const table = tableFrom(number, line, quotes);
    if (table) {
      end();
      for (const [at, row] of table.rows.entries()) {
        const cells = row.map((cell, column) => inline(cell, links, cut && table.last && at === table.rows.length - 1 && column === row.length - 1));
        const text = cells.filter(Boolean).join(' ');
        if (text) lines.push(text);
      }
      number += table.length - 1;
      continue;
    }
    // Its lines are one formula, whatever markdown would read each as.
    const formula = formulaFrom(number, line, quotes);
    block.push(formula.join('\n').trimStart());
    number += formula.length - 1;
  }
  end(true);
  return lines.join('\n');
}
