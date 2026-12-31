import { markdownSourceText, markdownTable } from '@memorylab/core';
import { Extension, Mark, Node, type MarkdownParseHelpers, type MarkdownToken } from '@tiptap/core';
import { Fragment, Slice, type Node as ProseMirrorNode, type Schema } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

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
      return { type: 'paragraph', raw, text, tokens: lexer.inlineTokens(text) };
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
  const rows = Array.from(table.querySelectorAll('tr'), (row) =>
    Array.from(row.children)
      .filter((cell) => cell.tagName === 'TH' || cell.tagName === 'TD')
      .map((cell) => cell.textContent ?? ''),
  ).filter((row) => row.length > 0);
  return rows.length ? Fragment.from(schema.text(markdownTable(rows))) : Fragment.empty;
};

/** A table or a link's definition, which the note editor shows and saves as the markdown it was written in. */
export const MarkdownSource = Node.create({
  name: 'markdownSource',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  parseHTML: () => [
    { tag: 'p[data-markdown-source]', preserveWhitespace: 'full' },
    // A table pasted from a page or a document.
    { tag: 'table', getContent: (table, schema) => tableContent(table as HTMLElement, schema) },
  ],
  renderHTML: () => ['p', { 'data-markdown-source': '' }, 0],
  // A table pasted at either end of what is pasted stays a block of its own, not joined to the text around it.
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        transformPasted: (slice) => {
          const isSource = (node: ProseMirrorNode | null) => node?.type.name === 'markdownSource';
          const { content } = slice;
          return new Slice(content, isSource(content.firstChild) ? 0 : slice.openStart, isSource(content.lastChild) ? 0 : slice.openEnd);
        },
      },
    }),
  ],
  markdownTokenName: 'table',
  parseMarkdown: asSource,
  renderMarkdown: (node, helpers) => helpers.renderChildren(node.content ?? []),
});

/** A table that TipTap's reader of a numbered list took for an item's text, read back from its markdown. */
export const TableSourceAsSource = Extension.create({
  name: 'tableSourceAsSource',
  markdownTokenName: 'tableSource',
  parseMarkdown: asSource,
});

export const DefinitionAsSource = Extension.create({
  name: 'definitionAsSource',
  markdownTokenName: 'def',
  parseMarkdown: asSource,
});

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
