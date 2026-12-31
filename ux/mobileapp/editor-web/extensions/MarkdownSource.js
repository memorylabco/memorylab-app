import { markdownSourceText, markdownTable, tableLength, tableRows } from '@memorylab/core';
import { Extension, Node } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { restoreNoteLinks } from './custom';

const asText = (token, helpers) => helpers.createTextNode(restoreNoteLinks(token.raw));

// The note editor shows no images, so an image in a note is the markdown that draws it.
export const ImageAsText = Extension.create({
  name: 'imageAsText',
  markdownTokenName: 'image',
  parseMarkdown: asText,
});

const asSource = (token, helpers) =>
  helpers.createNode('markdownSource', {}, [helpers.createTextNode(markdownSourceText(restoreNoteLinks(token.raw)))]);

const tableContent = (table, schema) => {
  const rows = tableRows(table);
  return rows.length ? Fragment.from(schema.text(markdownTable(rows))) : Fragment.empty;
};

function isWhole({ textContent }) {
  const lines = textContent.split('\n');
  return tableLength(lines, 0) === lines.length || /^\[[^\]]+\]:/.test(textContent);
}

/** A table or a link's definition, which the note editor shows and saves as the markdown it was written in. */
export const MarkdownSource = Node.create({
  name: 'markdownSource',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  parseHTML: () => [
    // Ahead of the paragraph's own rule, or one copied from a note goes in as text.
    { tag: 'p[data-markdown-source]', priority: 60, preserveWhitespace: 'full' },
    // A table pasted from a page or a document.
    { tag: 'table', getContent: (table, schema) => tableContent(table, schema) },
  ],
  renderHTML: () => ['p', { 'data-markdown-source': '' }, 0],
  // A table pasted at either end of what is pasted stays a block of its own, not joined to the text around it. Part of
  // one copied from the editor goes in as text does.
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        transformPasted: (slice) => {
          const isSource = (node) => node?.type.name === 'markdownSource' && isWhole(node);
          const { content } = slice;
          return new Slice(content, isSource(content.firstChild) ? 0 : slice.openStart, isSource(content.lastChild) ? 0 : slice.openEnd);
        },
      },
    }),
  ],
  markdownTokenName: 'table',
  parseMarkdown: asSource,
  renderMarkdown: (node, helpers) => (node.content ? helpers.renderChildren(node.content) : ''),
});

const DEFINITION =
  /^ {0,3}\[((?!\s*\])(?:\\[\s\S]|[^[\]\\])+)\]: *(?:\n[ \t]*)?([^<\s][^\s]*|<.*?>)(?:(?: +(?:\n[ \t]*)?| *\n[ \t]*)("(?:\\"?|[^"\\])*"|'[^'\n]*(?:\n[^'\n]+)*\n?'|\([^()]*\)))? *(?:\n+|$)/;
const unescape = (text) => text.replace(/\\([!-/:-@[-`{-~])/g, '$1');

// TipTap 3.13's marked keeps a link's definition only for the links that use it, so the line is read here, as marked does.
export const DefinitionAsSource = Extension.create({
  name: 'definitionAsSource',
  markdownTokenizer: {
    name: 'definitionAsSource',
    level: 'block',
    // A definition can't break into a paragraph.
    start: () => -1,
    tokenize: (src, tokens) => {
      const match = DEFINITION.exec(src);
      if (!match) return undefined;
      const [raw, label, href, title] = match;
      const tag = label.toLowerCase().replace(/\s+/g, ' ');
      // Only the note's own list of tokens holds the definitions its links look up.
      if (tokens.links && !tokens.links[tag]) {
        tokens.links[tag] = { href: unescape(href.replace(/^<(.*)>$/, '$1')), title: title && unescape(title.slice(1, -1)) };
      }
      return { type: 'definitionAsSource', raw };
    },
  },
  parseMarkdown: asSource,
});
