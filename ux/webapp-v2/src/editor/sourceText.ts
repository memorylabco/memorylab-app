import { Extension, Mark, type MarkdownParseHelpers, type MarkdownToken } from '@tiptap/core';

// The note editor has no inline code or HTML, so a code span, a tag or an entity in a note is text, as v1 reads it.

const TAG =
  /^<(?:[A-Za-z][\w-]*(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?|\/[A-Za-z][\w-]*\s*|!--[\s\S]*?--|\?[\s\S]*?\?|![A-Za-z][^>]*|!\[CDATA\[[\s\S]*?\]\])>/;
const TAG_START = /^<(?:[A-Za-z][\w-]*(?:[\s/>]|$)|\/[A-Za-z]|!--|\?|![A-Za-z]|!\[CDATA\[)/;
const BLOCK = /^ {0,3}([^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]*)*)/;
const ENTITY = /^&(?:#\d{1,7}|#[xX][\dA-Fa-f]{1,6}|[A-Za-z][A-Za-z\d]{1,31});/;
const ESCAPE = /^\\([!-/:-@[-`{-~])/;

const asText = (token: MarkdownToken, helpers: MarkdownParseHelpers) => helpers.createTextNode(token.raw ?? '');

const CodeSpanAsText = Extension.create({
  name: 'codeSpanAsText',
  markdownTokenName: 'codespan',
  parseMarkdown: asText,
});

const inlineAsText = (name: string, pattern: RegExp, first: string) =>
  Extension.create({
    name,
    markdownTokenizer: {
      name,
      level: 'inline',
      start: (src) => src.indexOf(first),
      tokenize: (src) => {
        const [raw] = src.match(pattern) ?? [];
        return raw ? { type: name, raw } : undefined;
      },
    },
    parseMarkdown: asText,
  });

const HtmlBlockAsParagraph = Extension.create({
  name: 'htmlBlockAsParagraph',
  markdownTokenizer: {
    name: 'htmlBlockAsParagraph',
    level: 'block',
    // Marked ends a paragraph where a block tokenizer could start.
    start: () => -1,
    tokenize: (src, _tokens, lexer) => {
      const [raw, text] = src.match(BLOCK) ?? [];
      if (raw === undefined || text === undefined || !TAG_START.test(text)) return undefined;
      return { type: 'paragraph', raw, text, tokens: lexer.inlineTokens(text) };
    },
  },
});

export const MarkupAsText = [
  CodeSpanAsText,
  inlineAsText('tagAsText', TAG, '<'),
  inlineAsText('entityAsText', ENTITY, '&'),
  HtmlBlockAsParagraph,
];

let keys = 0;
const nextKey = () => (keys += 1);

/** A character the note escaped with a backslash, which keeps its backslash when the note is saved. */
export const EscapedCharacter = Mark.create({
  name: 'escapedCharacter',
  inclusive: false,
  // Each escape has its own key, so two side by side stay apart and text typed between them takes no mark.
  addAttributes: () => ({ key: { default: null, parseHTML: nextKey, renderHTML: () => ({}) } }),
  parseHTML: () => [{ tag: 'span[data-escaped]' }],
  renderHTML: () => ['span', { 'data-escaped': '' }, 0],
  markdownTokenizer: {
    name: 'escapedCharacter',
    level: 'inline',
    start: (src) => src.indexOf('\\'),
    tokenize: (src) => {
      const match = ESCAPE.exec(src);
      return match ? { type: 'escapedCharacter', raw: match[0], text: match[1] } : undefined;
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.applyMark('escapedCharacter', [helpers.createTextNode(token.text ?? '')], { key: nextKey() }),
});
