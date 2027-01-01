import { followsBlankLine, numberedListTokenizer, withItemsOpeningWithParagraphs, withParagraphFirst, writeNoteMarkdown as writeMarkdown } from '@memorylab/core';
import { formulaEndsItem } from '@memorylab/core/formulas';
import {
  Extension,
  type Editor,
  type Extensions,
  type JSONContent,
  type MarkdownParseResult,
  type MarkdownToken,
} from '@tiptap/core';
import Bold from '@tiptap/extension-bold';
import CodeBlock from '@tiptap/extension-code-block';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import { ListItem, OrderedList } from '@tiptap/extension-list';
import { Markdown, type MarkdownManager } from '@tiptap/markdown';
import Paragraph from '@tiptap/extension-paragraph';
import Strike from '@tiptap/extension-strike';
import StarterKit from '@tiptap/starter-kit';

import { CaretOnFocus } from './caretOnFocus';
import { NoteLink, NoteLinkBracket } from './noteLink';
import { PastedText } from './pastedText';
import { Table } from './table';
import { Formulas } from './formula';
import { OwnParagraph, ownParagraph } from './ownParagraph';
import {
  CodeSpanAsText,
  DefinitionAsSource,
  EscapedCharacter,
  ImageAsText,
  MarkdownSource,
  MarkupAsText,
  SourceBlock,
} from './sourceText';
import { TypedMarkdown } from './typedMarkdown';

const longestFence = (code: string) => Math.max(0, ...[...code.matchAll(/^ {0,3}(`+)/gm)].map((match) => match[1]!.length));

// A fence longer than any fence in the code, so a fence inside it stays inside.
const FencedCodeBlock = CodeBlock.extend({
  renderMarkdown: (node, helpers) => {
    const code = helpers.renderChildren(node.content ?? []);
    const fence = '`'.repeat(Math.max(3, longestFence(code) + 1));
    return `${fence}${node.attrs?.language ?? ''}\n${code}\n${fence}`;
  },
});

// The editor has no task lists, so a task's box is text at the start of its item, in a paragraph of its own where
// the item opens with another block.
function withCheckboxAsText(token: MarkdownToken): MarkdownToken {
  const [checkbox, next, ...rest] = token.tokens ?? [];
  // Marked adds the box, alone or in a paragraph, without taking it out of the text of a paragraph it didn't read itself.
  const added = checkbox?.type === 'paragraph' && checkbox.tokens?.length === 1 ? checkbox.tokens[0] : checkbox;
  if (added?.type === 'checkbox' && next?.type === ownParagraph) return { ...token, tokens: [next, ...rest] };
  if (checkbox?.type !== 'checkbox') return token;
  const box: MarkdownToken = { type: 'text', raw: checkbox.raw, text: checkbox.raw };
  if (next && (next.type === 'text' || next.type === 'paragraph')) {
    return { ...token, tokens: [{ ...next, tokens: [box, ...(next.tokens ?? [])] }, ...rest] };
  }
  return { ...token, tokens: [{ type: 'paragraph', raw: checkbox.raw, tokens: [box] }, ...(next ? [next] : []), ...rest] };
}

// Marked reads an item's paragraphs as bare text, which TipTap puts in the item as it is after the first.
const withTextAsParagraphs = (token: MarkdownToken): MarkdownToken => ({
  ...token,
  tokens: token.tokens?.map((child) => (child.type === 'text' ? { ...child, type: 'paragraph' } : child)),
});

// In an item with blank lines in it, marked puts the box in the item's first paragraph.
const CheckboxAsText = Extension.create({
  name: 'checkboxAsText',
  markdownTokenName: 'checkbox',
  parseMarkdown: (token, helpers) => helpers.createTextNode(token.raw ?? ''),
});

// A list item opens with a paragraph, so an item that opens with a code block or a table opens with an empty one.
const opensWithParagraph = (parsed: MarkdownParseResult): MarkdownParseResult =>
  parsed && !Array.isArray(parsed) ? (withParagraphFirst(parsed) as JSONContent) : parsed;

type Tokenize = Parameters<typeof numberedListTokenizer>[0];

const tiptapsNumberedList = OrderedList.config.markdownTokenizer!;

// TipTap reads a numbered list's items itself, without the list item's reader.
const NoteOrderedList = OrderedList.extend({
  markdownTokenizer: {
    ...tiptapsNumberedList,
    tokenize: numberedListTokenizer(tiptapsNumberedList.tokenize as Tokenize) as typeof tiptapsNumberedList.tokenize,
  },
  parseMarkdown: (token, helpers) => {
    const parsed = OrderedList.config.parseMarkdown?.(token, helpers) ?? [];
    return parsed && !Array.isArray(parsed) ? (withItemsOpeningWithParagraphs(parsed) as JSONContent) : parsed;
  },
});

// TipTap lifts an image alone in its paragraph out of it, for an image node this editor doesn't have.
const NoteParagraph = Paragraph.extend({
  parseMarkdown: (token, helpers) =>
    token.tokens?.length === 1 && token.tokens[0]?.type === 'image'
      ? helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens))
      : (Paragraph.config.parseMarkdown?.(token, helpers) ?? []),
});

type ChildRenderer = { renderChild?: (node: JSONContent, index: number) => string };

// An item's blocks are indented its marker's width, or markdown reads them as outside it.
const NoteListItem = ListItem.extend({
  parseMarkdown: (token, helpers) =>
    opensWithParagraph(ListItem.config.parseMarkdown?.(withCheckboxAsText(withTextAsParagraphs(token)), helpers) ?? []),
  renderMarkdown: (node, helpers, context) => {
    const start = Number(context.meta?.parentAttrs?.start ?? 1);
    const numbered = context.parentType === 'orderedList';
    const marker = numbered ? `${start + (context.index ?? 0)}. ` : '- ';
    const [first, ...rest] = node.content ?? [];
    const opening = first ? helpers.renderChildren([first]) : '';
    // The phone's editor ends a numbered list at a line that isn't indented.
    const indented = numbered || formulaEndsItem(opening);
    let written = `${marker}${indented ? opening.replace(/\n(?=[^\n])/g, `\n${' '.repeat(marker.length)}`) : opening}`;
    rest.forEach((child, index) => {
      const content = (helpers as ChildRenderer).renderChild?.(child, index + 1) ?? helpers.renderChildren([child]);
      if (content === undefined || content === null) return;
      const lines = content.split('\n').map((line) => `${' '.repeat(marker.length)}${line}`).join('\n');
      written += followsBlankLine(node, index + 1) ? `\n\n${lines}` : `\n${lines}`;
    });
    // Marked reads a marker with a space and nothing after it as text.
    return written.startsWith(`${marker}\n`) ? `${marker.trimEnd()}${written.slice(marker.length)}` : written;
  },
});

// Where markdown would end a link's address early, it is written between angle brackets.
const linkDestination = (href: string) => {
  let depth = 0;
  for (const character of href) {
    if (character === '(') depth += 1;
    else if (character === ')' && --depth < 0) break;
  }
  return /[\s<>]/.test(href) || depth !== 0 ? `<${href.replace(/</g, '%3C').replace(/>/g, '%3E')}>` : href;
};

// Ranked after the other marks, so they are written around a link rather than inside it.
const NoteLinkMark = Link.extend({
  priority: 100,
  renderMarkdown: (node, helpers) => {
    const title = node.attrs?.title ? ` "${String(node.attrs.title).replace(/["\\]/g, '\\$&')}"` : '';
    return `[${helpers.renderChildren(node)}](${linkDestination(node.attrs?.href ?? '')}${title})`;
  },
});

/**
 * The extensions that decide how v2 reads and writes a note's markdown, in the dialect v1 and the phone use. With
 * `inlineCode`, for showing a note rather than editing it, a code span reads as code instead of as its text, and an
 * image as its description.
 */
export const noteExtensions = ({
  editing = [],
  inlineCode = false,
}: { editing?: Extensions; inlineCode?: boolean } = {}): Extensions => [
  StarterKit.configure({
    bold: false,
    italic: false,
    strike: false,
    code: inlineCode ? {} : false,
    codeBlock: false,
    listItem: false,
    orderedList: false,
    link: false,
    paragraph: false,
  }),
  NoteParagraph,
  NoteOrderedList,
  Bold,
  Italic,
  Strike,
  FencedCodeBlock,
  NoteListItem,
  NoteLinkMark,
  NoteMarkdown,
  // A reader draws tables itself.
  ...(inlineCode ? [MarkdownSource] : [CodeSpanAsText, ImageAsText, Table, SourceBlock]),
  ...MarkupAsText,
  OwnParagraph,
  CheckboxAsText,
  DefinitionAsSource,
  EscapedCharacter,
  // Marked tries the last one first, and `\(` would be an escape.
  ...(inlineCode ? [] : [Formulas]),
  NoteLink,
  NoteLinkBracket,
  PastedText,
  TypedMarkdown,
  CaretOnFocus,
  ...editing,
];

type Encoder = { encodeTextForMarkdown: (text: string) => string };

const NoteMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    const { editor } = this;
    const { content, contentType } = editor.options;
    const markdown = contentType === 'markdown' && typeof content === 'string' ? content : '';
    // TipTap would read it here, before it can be read safely.
    if (markdown) editor.options.content = '';
    this.parent?.(event);
    const manager = editor.markdown as MarkdownManager;
    const parse = manager.parse.bind(manager);
    manager.parse = (text) => {
      try {
        const parsed = parse(text);
        // TipTap would open an empty note for one the schema refuses.
        editor.schema.nodeFromJSON(parsed);
        return parsed;
      } catch (error) {
        console.error(error);
        return { type: 'doc', content: [{ type: 'markdownSource', content: [{ type: 'text', text }] }] };
      }
    };
    const read = manager.parse(markdown);
    // Without a block to hold the caret, all of the note would be selected.
    if (read.content?.length) editor.options.content = read;
    // writeNoteMarkdown escapes text itself.
    (editor.markdown as unknown as Encoder).encodeTextForMarkdown = (text) => text;
    editor.getMarkdown = () => writeNoteMarkdown(editor);
  },
});

/** Writes the note, or another document in its schema, as markdown that reads back as the editor shows it. */
export function writeNoteMarkdown(editor: Editor, shown: JSONContent = editor.getJSON()): string {
  const manager = editor.markdown as MarkdownManager;
  return writeMarkdown(shown, {
    serialize: (doc) => manager.serialize(doc),
    readsFormulas: true,
    // The schema fills in the attributes a parse leaves at their defaults, such as a link's target.
    read: (markdown) => editor.schema.nodeFromJSON(manager.parse(markdown)).toJSON(),
  });
}

/**
 * Shows another copy of the note's markdown in the editor by replacing only the part that differs, so the caret
 * stays by the text around it and the page doesn't scroll. It is neither an edit to save nor a step to undo.
 */
export function showNoteMarkdown(editor: Editor, markdown: string) {
  showDocument(editor, (editor.markdown as MarkdownManager).parse(markdown));
}

/** Shows another copy of the document as `showNoteMarkdown` does. */
export function showDocument(editor: Editor, parsed: JSONContent) {
  const next = parsed.content?.length ? editor.schema.nodeFromJSON(parsed) : editor.schema.topNodeType.createAndFill()!;
  const { doc } = editor.state;
  const start = doc.content.findDiffStart(next.content);
  if (start === null) return;
  let { a: endA, b: endB } = doc.content.findDiffEnd(next.content)!;
  // The two ends overlap where the text around a change repeats, as when a letter is typed beside the same letter.
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  editor.view.dispatch(
    editor.state.tr.replace(start, endA, next.slice(start, endB)).setMeta('preventUpdate', true).setMeta('addToHistory', false),
  );
}
