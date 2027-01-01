import { linkEscapeTokenizers, markdownSourceText, markdownTable, tableLength, tableRows, type PastedTable } from '@memorylab/core';
import { Extension, Mark, Node, type MarkdownParseHelpers, type MarkdownToken } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { Fragment, Slice, type Node as ProseMirrorNode, type Schema } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

import { ownParagraph } from './ownParagraph';

// The note editor has no inline code or HTML, so a code span, a tag or an entity in a note is text, as v1 reads it.

const TAG =
  /^<(?:[A-Za-z][\w-]*(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?|\/[A-Za-z][\w-]*\s*|!--[\s\S]*?--|\?[\s\S]*?\?|![A-Za-z][^>]*|!\[CDATA\[[\s\S]*?\]\])>/;
const TAG_START = /^<(?:[A-Za-z][\w-]*(?:[\s/>]|$)|\/[A-Za-z]|!--|\?|![A-Za-z]|!\[CDATA\[)/;
const BLOCK = /^ {0,3}([^\n]*(?:\n(?![ \t]*(?:\n|$))[^\n]*)*)/;
const ENTITY = /^&(?:#\d{1,7}|#[xX][\dA-Fa-f]{1,6}|[A-Za-z][A-Za-z\d]{1,31});/;
const ESCAPE = /^\\([!-/:-@[-`{-~])/;

const asText = (token: MarkdownToken, helpers: MarkdownParseHelpers) => helpers.createTextNode(token.raw ?? '');

export const CodeSpanAsText = Extension.create({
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
      return { type: ownParagraph, raw, text, tokens: lexer.inlineTokens(text) };
    },
  },
});

export const MarkupAsText = [
  inlineAsText('tagAsText', TAG, '<'),
  inlineAsText('entityAsText', ENTITY, '&'),
  HtmlBlockAsParagraph,
];

// The note editor shows no images, so an image in a note is the markdown that draws it.
export const ImageAsText = Extension.create({
  name: 'imageAsText',
  markdownTokenName: 'image',
  parseMarkdown: asText,
});

const asSource = (token: MarkdownToken, helpers: MarkdownParseHelpers) =>
  helpers.createNode('markdownSource', {}, [helpers.createTextNode(markdownSourceText(token.raw ?? ''))]);

const tableContent = (table: HTMLElement, schema: Schema) => {
  const rows = tableRows(table as unknown as PastedTable);
  return rows.length ? Fragment.from(schema.text(markdownTable(rows))) : Fragment.empty;
};

/** Reads a table pasted from a page or a document as the text of a block, in markdown. */
export const pastedTable = (attrs: Record<string, unknown> | null = null) => ({
  tag: 'table',
  getAttrs: () => attrs,
  getContent: (table: globalThis.Node, schema: Schema) => tableContent(table as HTMLElement, schema),
});

function isWhole({ textContent }: ProseMirrorNode) {
  const lines = textContent.split('\n');
  return tableLength(lines, 0) === lines.length || /^\[[^\]]+\]:/.test(textContent);
}

/**
 * Keeps a table, or a link's address, at either end of what is pasted a block of its own, not joined to the text around
 * it. Part of one copied from the editor goes in as text does.
 */
export const tablesStayBlocks = (holdsTables: (node: ProseMirrorNode) => boolean) =>
  new Plugin({
    props: {
      transformPasted: ({ content, openStart, openEnd }) =>
        new Slice(
          content,
          content.firstChild && holdsTables(content.firstChild) && isWhole(content.firstChild) ? 0 : openStart,
          content.lastChild && holdsTables(content.lastChild) && isWhole(content.lastChild) ? 0 : openEnd,
        ),
    },
  });

// Ahead of the paragraph's own rule, or one copied from a note goes in as text.
const noteSource = { tag: 'p[data-markdown-source]', priority: 60, preserveWhitespace: 'full' as const };

// A table a page keeps as code.
const pageSource = { ...noteSource, tag: 'pre[data-markdown-source]' };

/** A table or a link's definition, which the note editor shows and saves as the markdown it was written in. */
export const MarkdownSource = Node.create({
  name: 'markdownSource',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  parseHTML: () => [
    noteSource,
    pastedTable(),
  ],
  renderHTML: () => ['p', { 'data-markdown-source': '' }, 0],
  addProseMirrorPlugins: () => [tablesStayBlocks((node) => node.type.name === 'markdownSource')],
  markdownTokenName: 'table',
  parseMarkdown: asSource,
  renderMarkdown: (node, helpers) => helpers.renderChildren(node.content ?? []),
});

/** Where tables are drawn, the block for the ones that can't be, and for the address of a link. */
export const SourceBlock = MarkdownSource.extend({ markdownTokenName: undefined, parseMarkdown: undefined, parseHTML: () => [noteSource, pageSource] });

export const DefinitionAsSource = Extension.create({
  name: 'definitionAsSource',
  markdownTokenName: 'def',
  parseMarkdown: asSource,
});

// The marked every note editor on the page reads with.
new MarkdownManager().instance.use({ tokenizer: linkEscapeTokenizers });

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
