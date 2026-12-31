import { withItemsOpeningWithParagraphs, withParagraphFirst, withTableOnFirstLine, writeNoteMarkdown } from '@memorylab/core';
import StarterKit from '@tiptap/starter-kit';
import { Bold } from '@tiptap/extension-bold';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Italic } from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import { ListItem, OrderedList } from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Strike } from '@tiptap/extension-strike';
import { Markdown } from '@tiptap/markdown';
import { NoteLink, NoteLinkBracket } from './NoteLink';
import { MarkupAsText } from './MarkupAsText';
import { EscapedCharacter } from './EscapedCharacter';
import { DefinitionAsSource, ImageAsText, MarkdownSource, TableSourceAsSource } from './MarkdownSource';
import { preprocessNoteLinks } from './custom';

const longestFence = (code) => Math.max(0, ...[...code.matchAll(/^ {0,3}(`+)/gm)].map((match) => match[1].length));

// A fence longer than any fence in the code, so a fence inside it stays inside. TipTap's reads only backtick fences.
const FencedCodeBlock = CodeBlock.extend({
  parseMarkdown: (token, helpers) =>
    helpers.createNode('codeBlock', { language: token.lang || null }, token.text ? [helpers.createTextNode(token.text)] : []),
  renderMarkdown: (node, helpers) => {
    const code = node.content ? helpers.renderChildren(node.content) : '';
    const fence = '`'.repeat(Math.max(3, longestFence(code) + 1));
    return `${fence}${node.attrs?.language || ''}\n${code}\n${fence}`;
  },
});

// TipTap's list item numbers itself from 1, whatever the list's start. TipTap reads a numbered list's items itself,
// without the list item's reader.
const NumberedFromItsStart = OrderedList.extend({
  parseMarkdown: (token, helpers) => {
    const parsed = OrderedList.config.parseMarkdown({ ...token, items: token.items?.map(withTableOnFirstLine) }, helpers);
    return parsed && !Array.isArray(parsed) ? withItemsOpeningWithParagraphs(parsed) : parsed;
  },
  // Each item is told its number, which sets how far its blocks are indented.
  renderMarkdown: (node, helpers) => {
    const start = node.attrs?.start ?? 1;
    return (node.content ?? [])
      .map((item, index) => helpers.renderChildren([{ ...item, attrs: { ...item.attrs, number: start + index } }]))
      .join('\n');
  },
});

// Markdown pasted as plain text stays text, as it does when typed. Typing it still formats it.
const withoutPasteRules = { addPasteRules: () => [] };

const TASK_BOX = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+(\[[ xX]\] )/;

// The editor has no task lists, so a task's box is text at the start of its item, in a paragraph of its own where
// the item opens with another block.
function withCheckboxAsText(token) {
  const [first, ...rest] = token.tokens ?? [];
  const [, box] = (token.task && TASK_BOX.exec(token.raw ?? '')) || [];
  if (!box) return token;
  const text = { type: 'text', raw: box, text: box };
  if (first?.type === 'paragraph') return { ...token, tokens: [{ ...first, tokens: [text, ...(first.tokens ?? [])] }, ...rest] };
  return { ...token, tokens: [{ type: 'paragraph', raw: box, tokens: [text] }, ...(first ? [first] : []), ...rest] };
}

// Marked 15 reads each paragraph of an item with blank lines in it as bare text, which TipTap 3.13 puts in the item as it is.
const withTextAsParagraphs = (token) => ({
  ...token,
  tokens: token.tokens?.map((child) => (child.type === 'text' ? { ...child, type: 'paragraph' } : child)),
});

// A list item opens with a paragraph, so an item that opens with a code block or a table opens with an empty one.
const opensWithParagraph = (parsed) => (parsed && !Array.isArray(parsed) ? withParagraphFirst(parsed) : parsed);

// TipTap lifts an image alone in its paragraph out of it, for an image node this editor doesn't have.
const NoteParagraph = Paragraph.extend({
  parseMarkdown: (token, helpers) =>
    token.tokens?.length === 1 && token.tokens[0].type === 'image'
      ? helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens))
      : Paragraph.config.parseMarkdown(token, helpers),
});

const NoteListItem = ListItem.extend({
  parseMarkdown: (token, helpers) =>
    opensWithParagraph(ListItem.config.parseMarkdown(withCheckboxAsText(withTextAsParagraphs(token)), helpers)),
  renderMarkdown: (node, helpers, context) => {
    // Marked reads a marker with a space and nothing after it as text.
    const marker = context.parentType === 'orderedList' ? `${node.attrs?.number ?? context.index + 1}.` : '-';
    const [first, ...rest] = node.content ?? [];
    const opening = first ? helpers.renderChildren([first]) : '';
    const output = [opening || rest.length === 0 ? `${marker} ${opening}` : marker];
    for (const child of rest) {
      const written = helpers.renderChildren([child]);
      if (!written) continue;
      // A table or a definition is indented the marker's width, or markdown reads it as the item's text.
      const source = child.type === 'markdownSource';
      const indent = (line) => (source ? `${' '.repeat(marker.length + 1)}${line}` : helpers.indent(line));
      // A paragraph after a blank line stays a paragraph of its own, but a blank line after the marker alone ends the item.
      if (child.type === 'paragraph' || (source && opening)) output.push('');
      output.push(...written.split('\n').map((line) => (line ? indent(line) : line)));
    }
    return output.join('\n');
  },
});

// Where markdown would end a link's address early, it is written between angle brackets.
const linkDestination = (href) => {
  let depth = 0;
  for (const character of href) {
    if (character === '(') depth += 1;
    else if (character === ')' && --depth < 0) break;
  }
  return /[\s<>]/.test(href) || depth !== 0 ? `<${href.replace(/</g, '%3C').replace(/>/g, '%3E')}>` : href;
};

const NoteLinkMark = Link.extend({
  addAttributes() {
    return { ...this.parent?.(), title: { default: null } };
  },
  renderMarkdown: (node, helpers) => {
    const title = node.attrs?.title ? ` "${String(node.attrs.title).replace(/["\\]/g, '\\$&')}"` : '';
    return `[${helpers.renderChildren(node)}](${linkDestination(node.attrs?.href ?? '')}${title})`;
  },
});

const NoteMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event);
    const { editor } = this;
    editor.getMarkdown = () =>
      writeNoteMarkdown(editor.getJSON(), {
        serialize: (doc) => editor.markdown.serialize(doc),
        // The schema fills in the attributes a parse leaves at their defaults, such as a link's target.
        read: (markdown) => editor.schema.nodeFromJSON(editor.markdown.parse(toNoteEditorContent(markdown))).toJSON(),
        // A linked note's title is read in as HTML, so a backslash in it stays.
        readsAsWritten: (text) => text.marks?.some((mark) => mark.type === 'noteLink' && mark.attrs?.noteId) ?? false,
      });
  },
});

/**
 * The extensions that decide how a note's markdown is read and written. The
 * phone's editor bundle builds from this list, and v1's InlineEditor from its
 * own copy, so a note saved on one reads the same on the other. Unlike v1's,
 * this writes no empty paragraphs at a note's end, and escapes markdown
 * characters typed as text, as v2 does.
 *
 * @param {object}   [options]
 * @param {object}   [options.noteLink] - NoteLink, configured by the caller
 * @param {object[]} [options.editing]  - Extensions with no schema, such as a placeholder
 */
export const noteContentExtensions = ({ noteLink = NoteLink, editing = [] } = {}) => [
  StarterKit.configure({
    bold: false,
    italic: false,
    strike: false,
    code: false,
    codeBlock: false,
    orderedList: false,
    listItem: false,
    link: false,
    paragraph: false,
  }),
  NoteParagraph,
  Bold.extend(withoutPasteRules),
  Italic.extend(withoutPasteRules),
  Strike.extend(withoutPasteRules),
  FencedCodeBlock,
  NumberedFromItsStart,
  NoteListItem,
  NoteLinkMark,
  NoteMarkdown,
  ...MarkupAsText,
  ImageAsText,
  MarkdownSource,
  TableSourceAsSource,
  DefinitionAsSource,
  EscapedCharacter,
  ...editing,
  noteLink,
  NoteLinkBracket,
];

/** Note markdown as the editor loads it, with `contentType: 'markdown'`. */
export const toNoteEditorContent = (markdown) => preprocessNoteLinks(markdown ?? '');
