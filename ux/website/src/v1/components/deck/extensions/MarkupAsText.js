import { Extension } from '@tiptap/core';
import { restoreNoteLinks } from '../../../utils/content-formatter/custom';

// The note editor has no inline code or HTML, so a code span or tag in a note is
// text, apart from the spans toNoteEditorContent writes for note links.

const TAG =
  /^<(?:[A-Za-z][\w-]*(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?|\/[A-Za-z][\w-]*\s*|!--[\s\S]*?--|\?[\s\S]*?\?|![A-Za-z][^>]*|!\[CDATA\[[\s\S]*?\]\])>/;
const NOTE_LINK_OPEN = /^<span (?:class="note-link-bracket"|data-note-id=)/;
const SPAN_CLOSE = /^<\/span\s*>$/;
const TAG_START = /^<(?:[A-Za-z][\w-]*(?:[\s/>]|$)|\/[A-Za-z]|!--|\?|![A-Za-z]|!\[CDATA\[)/;
const BLOCK = /^ {0,3}([^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]*)*)/;

const count = (tokens, pattern) => tokens.filter((t) => t.type === 'html' && pattern.test(t.raw)).length;
const insideNoteLink = (tokens) => count(tokens, NOTE_LINK_OPEN) > count(tokens, SPAN_CLOSE);

const asText = (token, helpers) => helpers.createTextNode(restoreNoteLinks(token.raw));

const CodeSpanAsText = Extension.create({
  name: 'codeSpanAsText',
  markdownTokenName: 'codespan',
  parseMarkdown: asText,
});

const TagAsText = Extension.create({
  name: 'tagAsText',
  markdownTokenizer: {
    name: 'tagAsText',
    level: 'inline',
    start: (src) => src.indexOf('<'),
    tokenize: (src, tokens) => {
      const [raw] = src.match(TAG) ?? [];
      if (!raw || NOTE_LINK_OPEN.test(raw) || (SPAN_CLOSE.test(raw) && insideNoteLink(tokens))) return undefined;
      return { type: 'tagAsText', raw };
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
    tokenize: (src, _tokens, helper) => {
      const [raw, text] = src.match(BLOCK);
      if (!TAG_START.test(text) || NOTE_LINK_OPEN.test(text)) return undefined;
      return { type: 'paragraph', raw, text, tokens: helper.inlineTokens(text) };
    },
  },
});

export const MarkupAsText = [CodeSpanAsText, TagAsText, HtmlBlockAsParagraph];
