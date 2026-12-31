import { renderNestedMarkdownContent, type Editor, type Extensions, type JSONContent } from '@tiptap/core';
import CodeBlock from '@tiptap/extension-code-block';
import Link from '@tiptap/extension-link';
import { ListItem } from '@tiptap/extension-list';
import { Markdown, type MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';

import { NoteLink, NoteLinkBracket } from './noteLink';
import { CodeSpanAsText, EscapedCharacter, MarkupAsText } from './sourceText';

const ALL_PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]/g;
const INLINE_MARKUP = /[\\`*_[\]~<]/g;
const LINE_START_MARKUP = /^(?:[#>+\-=]|\d{1,9}(?=[.)]))/;

// How hard a block's typed text is escaped: not at all, where markdown would read it as markup, or every punctuation mark.
type Escaping = 0 | 1 | 2;

const longestFence = (code: string) => Math.max(0, ...[...code.matchAll(/^ {0,3}(`+)/gm)].map((match) => match[1]!.length));

// A fence longer than any fence in the code, so a fence inside it stays inside.
const FencedCodeBlock = CodeBlock.extend({
  renderMarkdown: (node, helpers) => {
    const code = helpers.renderChildren(node.content ?? []);
    const fence = '`'.repeat(Math.max(3, longestFence(code) + 1));
    return `${fence}${node.attrs?.language ?? ''}\n${code}\n${fence}`;
  },
});

// Nested items are indented two spaces under any marker, as v1 and the phone write them.
const NoteListItem = ListItem.extend({
  renderMarkdown: (node, helpers, context) => {
    const start = Number(context.meta?.parentAttrs?.start ?? 1);
    const marker = context.parentType === 'orderedList' ? `${start + (context.index ?? 0)}. ` : '- ';
    return renderNestedMarkdownContent(node, helpers, marker, context);
  },
});

// Ranked after the other marks, so they are written around a link rather than inside it.
const NoteLinkMark = Link.extend({ priority: 100 });

/**
 * The extensions that decide how v2 reads and writes a note's markdown, in the dialect v1 and the phone use. With
 * `inlineCode`, for showing a note rather than editing it, a code span reads as code instead of as its text.
 */
export const noteExtensions = ({
  editing = [],
  inlineCode = false,
}: { editing?: Extensions; inlineCode?: boolean } = {}): Extensions => [
  StarterKit.configure({ code: inlineCode ? {} : false, codeBlock: false, listItem: false, link: false }),
  FencedCodeBlock,
  NoteListItem,
  NoteLinkMark,
  NoteMarkdown,
  ...(inlineCode ? [] : [CodeSpanAsText]),
  ...MarkupAsText,
  EscapedCharacter,
  NoteLink,
  NoteLinkBracket,
  ...editing,
];

type Encoder = { encodeTextForMarkdown: (text: string) => string };

const NoteMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event);
    const { editor } = this;
    // writeNoteMarkdown escapes text itself.
    (editor.markdown as unknown as Encoder).encodeTextForMarkdown = (text) => text;
    editor.getMarkdown = () => writeNoteMarkdown(editor);
  },
});

const hasMark = (node: JSONContent, type: string) => node.marks?.some((mark) => mark.type === type) ?? false;

function escapeText(node: JSONContent, escaping: Escaping, atLineStart: boolean): JSONContent {
  const text = node.text ?? '';
  const marks = node.marks?.filter((mark) => mark.type !== 'escapedCharacter');
  if (hasMark(node, 'noteLinkBracket')) return node;
  if (hasMark(node, 'escapedCharacter')) return { ...node, text: text.replace(ALL_PUNCTUATION, '\\$&'), marks };
  if (escaping === 0) return node;
  if (escaping === 2) return { ...node, text: text.replace(ALL_PUNCTUATION, '\\$&') };
  const inline = text.replace(INLINE_MARKUP, '\\$&');
  return { ...node, text: atLineStart ? inline.replace(LINE_START_MARKUP, (start) => (/\d/.test(start) ? `${start}\\` : `\\${start}`)) : inline };
}

const isTextblock = (node: JSONContent) => node.type === 'paragraph' || node.type === 'heading';

function escapeBlocks(node: JSONContent, escaping: Map<JSONContent, Escaping>): JSONContent {
  if (isTextblock(node)) {
    const level = escaping.get(node) ?? 0;
    return { ...node, content: node.content?.map((child, index) => (child.type === 'text' ? escapeText(child, level, index === 0) : child)) };
  }
  return node.content ? { ...node, content: node.content.map((child) => escapeBlocks(child, escaping)) } : node;
}

type Block = { node: JSONContent; key: string };

const markKey = (marks: JSONContent['marks']) =>
  JSON.stringify(
    (marks ?? [])
      .filter((mark) => mark.type !== 'escapedCharacter')
      .map((mark) => [mark.type, mark.attrs ?? {}])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  );

// What a reader sees of a block: where it sits, its kind, and its text with formatting.
function inlineKey(content: JSONContent[] = []) {
  const runs: [string, string][] = [];
  for (const child of content) {
    const run: [string, string] = child.type === 'text' ? [markKey(child.marks), child.text ?? ''] : [child.type ?? '', ''];
    const last = runs.at(-1);
    if (child.type === 'text' && last && last[0] === run[0]) last[1] += run[1];
    else runs.push(run);
  }
  return JSON.stringify(runs);
}

function blocks(node: JSONContent, path = ''): Block[] {
  if (isTextblock(node) || node.type === 'codeBlock') {
    if (!node.content?.length) return [];
    return [{ node, key: `${path}/${node.type}:${JSON.stringify(node.attrs ?? {})}:${inlineKey(node.content)}` }];
  }
  return (node.content ?? []).flatMap((child) => blocks(child, `${path}/${node.type}`));
}

const isEmptyParagraph = (node: JSONContent | undefined) => node?.type === 'paragraph' && !node.content?.length;

// TipTap adds an empty paragraph after a last list or block, for the caret, and markdown can't hold one there.
function withoutTrailingEmptyParagraphs(doc: JSONContent): JSONContent {
  const content = [...(doc.content ?? [])];
  while (isEmptyParagraph(content.at(-1))) content.pop();
  return { ...doc, content };
}

/**
 * Writes the note, or another document in its schema, as markdown that reads back as the editor shows it. Text loaded from markdown goes out as it came in,
 * and text the user typed is escaped only in the blocks where markdown would otherwise read it as formatting.
 */
export function writeNoteMarkdown(editor: Editor, shown: JSONContent = editor.getJSON()): string {
  const manager = editor.markdown as MarkdownManager;
  const doc = withoutTrailingEmptyParagraphs(shown);
  const wanted = blocks(doc);
  const escaping = new Map<JSONContent, Escaping>();

  for (;;) {
    const markdown = manager.serialize(escapeBlocks(doc, escaping));
    // The schema fills in the attributes a parse leaves at their defaults, such as a link's target.
    const read = blocks(editor.schema.nodeFromJSON(manager.parse(markdown)).toJSON());
    const splitLast = read.length > wanted.length;
    const misread = wanted
      .filter(({ key }, index) => read[index]?.key !== key || (splitLast && index === wanted.length - 1))
      .map(({ node }) => node);
    const raised = misread.filter((node) => (escaping.get(node) ?? 0) < 2);
    if (raised.length === 0) return markdown;
    for (const node of raised) escaping.set(node, ((escaping.get(node) ?? 0) + 1) as Escaping);
  }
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
