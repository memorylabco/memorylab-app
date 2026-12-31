import { stripNoteLinks } from '@memorylab/core';
import { formulaTokenizers, withBarsInFormulas, type FormulaToken } from '@memorylab/core/formulas';
import { Marked, Tokenizer, type Token, type TokenizerAndRendererExtension, type Tokens } from 'marked';

import { clozeParts } from './cloze';
import { linesOfList, withItemsIndented } from './listIndent';

export type Marks = { bold?: true; italic?: true; strike?: true; underline?: true; code?: true; filled?: true };

export type FormulaRun = Marks & { tex: string; display: boolean };

export type Run = FormulaRun | (Marks & ({ text: string } | { blank: number; answer: string }));

export type Cell = { runs: Run[]; align: 'left' | 'center' | 'right' };

export type Block =
  | { kind: 'paragraph'; runs: Run[] }
  | { kind: 'heading'; level: number; runs: Run[] }
  | { kind: 'list'; items: { marker: string; blocks: Block[] }[] }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'code'; runs: Run[] }
  | { kind: 'table'; header: Cell[]; rows: Cell[][] }
  | { kind: 'rule' };

/** How a cloze's blanks show: numbered, as a line, or as their answers. */
export type Blanks = 'numbered' | 'lines' | 'answers';

const inline = (name: string, pattern: RegExp, start: string, inner?: (match: RegExpExecArray) => string): TokenizerAndRendererExtension => ({
  name,
  level: 'inline',
  start: (src) => src.indexOf(start),
  tokenizer(src) {
    const match = pattern.exec(src);
    return match ? { type: name, raw: match[0], tokens: inner ? this.lexer.inlineTokens(inner(match)) : [] } : undefined;
  },
});

const UP_TO_BLANK_LINE = /^[^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]*)*/;

// Note links and citations follow the web's markdown extensions, and a tag is text there too.
const readerOf = (inNote: boolean) =>
  new Marked({
    extensions: [
      inline('noteLink', /^\[\[(?:[^\]|]+\|([^\]]+)|([^\]|]+))\]\]/, '[[', (match) => match[1] ?? match[2]),
      inline('citation', /^\[source:[0-9a-f-]{36}\]/i, '[source:'),
      inline('underline', /^\+\+([\s\S]+?)\+\+/, '++', (match) => match[1]),
      ...formulaTokenizers(inNote).map(
        ({ name, level, start, tokenize }): TokenizerAndRendererExtension => ({ name, level, start, tokenizer: (src, before) => tokenize(src, before) }),
      ),
    ],
    tokenizer: {
      list(src) {
        const lines = linesOfList(src);
        const indented = lines && withItemsIndented(lines);
        // False leaves it to marked.
        if (!indented || indented.every((line, at) => line === lines[at])) return false;
        const list = Tokenizer.prototype.list.call(this, indented.join('\n'));
        // Marked goes on from the end of what it read, in the lines as they were.
        return list ? { ...list, raw: lines.slice(0, list.raw.split('\n').length).join('\n') } : false;
      },
      html(src) {
        if (!this.rules.block.html.test(src)) return undefined;
        const [raw] = UP_TO_BLANK_LINE.exec(src)!;
        return { type: 'paragraph', raw, text: raw, tokens: this.lexer.inline(raw) } as unknown as Tokens.HTML;
      },
      tag(src) {
        const [raw] = this.rules.inline.tag.exec(src) ?? [];
        return raw ? ({ type: 'text', raw, text: raw } as unknown as Tokens.Tag) : undefined;
      },
    },
  });

const noteReader = readerOf(true);
const answerReader = readerOf(false);

// Each blank stands in the markdown as one character of Unicode's private use area, which markdown reads as text.
const FIRST_BLANK = 0xe000;
const BLANK = /([\uE000-\uF8FF])/;

type Fill = (text: string, marks: Marks) => Run[];

const asText: Fill = (text, marks) => (text ? [{ ...marks, text }] : []);

const MARKS = ['bold', 'italic', 'strike', 'underline', 'code', 'filled'] as const;

/** The runs with text that marked splits, as at an escape, in one piece. */
function joined(runs: Run[]): Run[] {
  const kept: Run[] = [];
  for (const run of runs) {
    const last = kept.at(-1);
    if (last && 'text' in last && 'text' in run && MARKS.every((mark) => last[mark] === run[mark])) kept[kept.length - 1] = { ...last, text: last.text + run.text };
    else kept.push(run);
  }
  return kept;
}

const isBlank = (run: Run) => 'text' in run && !run.text.trim();

/** A line's runs without the space at its ends, or none if it holds no more than space. */
export function trimmed(runs: Run[]): Run[] {
  const from = runs.findIndex((run) => !isBlank(run));
  if (from === -1) return [];
  const kept = runs.slice(from, runs.findLastIndex((run) => !isBlank(run)) + 1);
  return kept.map((run, at) => {
    if (!('text' in run)) return run;
    const text = at === 0 ? run.text.trimStart() : run.text;
    return { ...run, text: at === kept.length - 1 ? text.trimEnd() : text };
  });
}

function runsOf(tokens: Token[] | undefined, fill: Fill, marks: Marks = {}): Run[] {
  const runs = (tokens ?? []).flatMap((token): Run[] => {
    const inner = (added: Marks = {}) => runsOf((token as Tokens.Generic).tokens, fill, { ...marks, ...added });
    switch (token.type) {
      case 'strong':
        return inner({ bold: true });
      case 'em':
        return inner({ italic: true });
      case 'del':
        return inner({ strike: true });
      case 'underline':
        return inner({ underline: true });
      case 'codespan':
        return fill((token as Tokens.Codespan).text, { ...marks, code: true });
      case 'br':
        return fill('\n', marks);
      case 'image':
      case 'citation':
        return [];
      case 'formulaBlock':
      case 'formulaInline': {
        const { tex, display } = token as unknown as FormulaToken;
        return [{ ...marks, tex, display }];
      }
      case 'checkbox':
        return fill(token.raw, marks);
      case 'escape':
        return fill((token as Tokens.Escape).text, marks);
      default:
        return (token as Tokens.Generic).tokens ? inner() : fill(((token as Tokens.Text).text ?? token.raw).replace(/[ \t]*\n[ \t]*/g, '\n'), marks);
    }
  });
  return joined(runs);
}

// Without U+FE0E, iOS draws the square as an emoji.
const BULLETS = ['•', '◦', '▪\uFE0E'];

/** The marker of the item at `at` in a list `depth` lists deep, numbered from `start` if it has one. */
export const markerOf = (at: number, depth: number, start?: number) => (start === undefined ? BULLETS[Math.min(depth, BULLETS.length - 1)] : `${start + at}.`);

// A cell holds one line of markdown, so a line break in it is written as a tag.
const inCell =
  (fill: Fill): Fill =>
  (text, marks) =>
    fill(text.replace(/<br\s*\/?>/gi, '\n'), marks);

// Marked puts a task's box before the item's text, not in it.
function withBoxInLine(tokens: Token[]): Token[] {
  const [box, text, ...rest] = tokens;
  return box?.type === 'checkbox' && text?.type === 'text' ? [{ ...text, tokens: [box, ...(text.tokens ?? [])] } as Token, ...rest] : tokens;
}

function blocksOf(tokens: Token[], fill: Fill, depth = 0): Block[] {
  return tokens.flatMap((token): Block[] => {
    switch (token.type) {
      case 'space':
        return [];
      case 'heading':
        return [{ kind: 'heading', level: (token as Tokens.Heading).depth, runs: runsOf(token.tokens, fill) }];
      case 'list': {
        const { items, ordered, start } = token as Tokens.List;
        return [{ kind: 'list', items: items.map((item, at) => ({ marker: markerOf(at, depth, ordered ? Number(start) : undefined), blocks: blocksOf(withBoxInLine(item.tokens), fill, depth + 1) })) }];
      }
      case 'blockquote':
        return [{ kind: 'quote', blocks: blocksOf((token as Tokens.Blockquote).tokens, fill, depth) }];
      case 'code':
        return [{ kind: 'code', runs: fill((token as Tokens.Code).text, {}) }];
      case 'table': {
        const cellOf = ({ tokens: cell, align }: Tokens.TableCell): Cell => ({ runs: runsOf(cell, inCell(fill)), align: align ?? 'left' });
        const { header, rows } = token as Tokens.Table;
        return [{ kind: 'table', header: header.map(cellOf), rows: rows.map((row) => row.map(cellOf)) }];
      }
      case 'hr':
        return [{ kind: 'rule' }];
      // Markdown hides a line it reads as a link's definition, which in a note is more often a footnote.
      case 'def':
        return [{ kind: 'paragraph', runs: fill(token.raw.trim(), {}) }];
      case 'paragraph':
        return [{ kind: 'paragraph', runs: runsOf(token.tokens, fill) }];
      default: {
        const runs = runsOf([token], fill);
        return runs.length ? [{ kind: 'paragraph', runs }] : [];
      }
    }
  });
}

const read = (reader: Marked, markdown: string) => reader.lexer(withBarsInFormulas(markdown));

/** A card's markdown as blocks. An `answer` is Study AI's own, in which brackets always hold a formula. */
export function readMarkdown(markdown: string, answer = false): Block[] {
  return blocksOf(read(answer ? answerReader : noteReader, markdown), asText);
}

// A blank's answer sits inside a line, so one that markdown reads as more than a paragraph's text shows as written.
function answerRuns(markdown: string, marks: Marks): Run[] {
  const [only, ...others] = readMarkdown(markdown);
  const runs: Run[] = only?.kind === 'paragraph' && others.length === 0 ? only.runs : [{ text: stripNoteLinks(markdown) }];
  return runs.map((run) => ({ ...marks, ...run, filled: true }) as Run);
}

/** A cloze's markdown as blocks, each `{{answer}}` in it shown as `blanks` says. */
export function readCloze(text: string, blanks: Blanks): Block[] {
  const parts = clozeParts(text);
  const answers = parts.flatMap((part) => ('answer' in part ? [part.answer] : []));
  const seen = new Set<number>();
  const fill: Fill = (value, marks) =>
    value.split(BLANK).flatMap((piece, at): Run[] => {
      const number = piece.charCodeAt(0) - FIRST_BLANK + 1;
      if (at % 2 === 0 || number > answers.length) return asText(piece, marks);
      seen.add(number);
      if (blanks === 'lines') return [{ ...marks, text: '_____' }];
      return blanks === 'answers' ? answerRuns(answers[number - 1], marks) : [{ ...marks, blank: number, answer: answers[number - 1] }];
    });
  const marked = (part: (typeof parts)[number]) => ('answer' in part ? String.fromCharCode(FIRST_BLANK + part.blank - 1) : part.text);
  const blocks = blocksOf(read(noteReader, parts.map(marked).join('')), fill);
  // Where markdown would hide a blank, the cloze shows as written, so no blank is lost.
  if (seen.size === answers.length) return blocks;
  return [{ kind: 'paragraph', runs: fill(parts.map((part) => ('answer' in part ? marked(part) : stripNoteLinks(part.text))).join(''), {}) }];
}
