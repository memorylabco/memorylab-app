type Options = {
  /** The markdown was cut at a length, so a mark, a link or an escape at its end may have lost its other half. */
  cut?: boolean;
};

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const PLAIN = /[^\\`<[\]!*_~+\n]+/y;
const AUTOLINK = /<([A-Za-z][A-Za-z\d+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/y;
const TAG = /<(?:[A-Za-z][\w-]*(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?|\/[A-Za-z][\w-]*\s*|!--[\s\S]*?--)>/y;
const ADDRESS_START = /(?:^|[^A-Za-z\d])(?:https?:\/\/|www\.)[^\s]*$/;
const ADDRESS_REST = /[^\s\\<*`~[\])]+/y;
const NOTE_LINK = /\[\[(?:[^\]|]{1,1000}\|)?([^\]|][^\]]{0,1000})\]\]/y;
const CUT_NOTE_LINK = /\[\[(?:[^\]|]{0,1000}$|[^\]|]{1,1000}\|([^\]]{0,1000})\]?$)/y;
const TARGET = /\(\s*(?:<(?:\\.|[^\\<>\n])*>|(?:\\.|[^\s\\()]|\((?:\\.|[^\s\\()])*\))*)(?:\s+(?:"(?:\\.|[^\\"])*"|'(?:\\.|[^\\'])*'|\((?:\\.|[^\\()])*\)))?\s*\)/y;
const CUT_TARGET = /\((?:<[^>\n]*|[^\s)]*(?:\s+["'(][^\n]*)?)$/y;

const UNDERLINED = /\+\+([\s\S]+?)\+\+/y;
const CUT_UNDERLINED = /\+\+(?=\S|$)/y;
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

type Run = { char: string; piece: number; count: number; length: number; opens: boolean; closes: boolean };

const isSpace = (char: string) => char === '' || /\s/.test(char);
const isPunctuation = (char: string) => /[\p{P}\p{S}]/u.test(char);

/** Whether a run of `*`, `_` or `~` between two characters can open formatting, and close it. */
function sides(char: string, before: string, after: string) {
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

  const take = (piece: string, length: number) => {
    pieces.push(piece);
    index += length;
  };

  while (index < text.length) {
    const char = text[index]!;
    const next = text[index + 1] ?? '';
    let match: RegExpExecArray | null;

    if (char === '\\') {
      if (next === '\n') take('\n', 2);
      else if (ESCAPABLE.test(next)) take(next, 2);
      else take(cut && next === '' ? '' : char, 1);
    } else if (char === '\n') {
      const broken = / {2,}$/.test(pieces[pieces.length - 1] ?? '');
      take(broken ? '\n' : ' ', 1);
    } else if (char === '`') {
      const marks = at(BACKTICKS, text, index)![0];
      const close = closingBackticks(text, index + marks.length, marks.length);
      if (close === undefined) take(cut ? '' : marks, marks.length);
      else take(text.slice(index + marks.length, close).replace(/\n/g, ' '), close + marks.length - index);
    } else if (char === '<') {
      if ((match = at(AUTOLINK, text, index))) take(match[1]!, match[0].length);
      else if ((match = at(TAG, text, index))) take(match[0], match[0].length);
      else take(char, 1);
    } else if (char === '[' && (match = at(NOTE_LINK, text, index))) {
      take(inline(match[1]!, links, false), match[0].length);
    } else if (char === '[' && cut && (match = at(CUT_NOTE_LINK, text, index))) {
      take(inline(match[1] ?? '', links, true), match[0].length);
    } else if (char === '[' || (char === '!' && next === '[' && !at(NOTE_LINK, text, index + 1))) {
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
      else if (cut && (match = at(CUT_UNDERLINED, text, index))) take('', 2);
      else take(char, 1);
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
    } else if (char === '!') {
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

  // A link's name may have been cut before its closing bracket.
  const unnamed = cut ? brackets.pop() : undefined;
  if (unnamed) pieces[unnamed.piece] = '';
  const unclosed = new Set(runs.filter((run) => run.opens && !run.closes));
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
 * A note's markdown as the text its own screen shows, one line for each block, and without the marks. It reads
 * markdown as the editor does: formatting, links to notes and pages, and every character the editor escapes.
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
  for (const [number, source] of sources.entries()) {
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
    block.push(line.trimStart());
  }
  end(true);
  return lines.join('\n');
}
