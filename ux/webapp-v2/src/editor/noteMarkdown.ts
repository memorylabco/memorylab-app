import { writeNoteMarkdown as writeMarkdown } from '@memorylab/core';
import { renderNestedMarkdownContent, type Editor, type Extensions, type JSONContent } from '@tiptap/core';
import Bold from '@tiptap/extension-bold';
import CodeBlock from '@tiptap/extension-code-block';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import { ListItem } from '@tiptap/extension-list';
import { Markdown, type MarkdownManager } from '@tiptap/markdown';
import Strike from '@tiptap/extension-strike';
import StarterKit from '@tiptap/starter-kit';

import { NoteLink, NoteLinkBracket } from './noteLink';
import { CodeSpanAsText, EscapedCharacter, MarkupAsText } from './sourceText';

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

// Markdown pasted as plain text stays text, as it does when typed. Typing it still formats it.
const withoutPasteRules = { addPasteRules: () => [] };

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
  StarterKit.configure({
    bold: false,
    italic: false,
    strike: false,
    code: inlineCode ? {} : false,
    codeBlock: false,
    listItem: false,
    link: false,
  }),
  Bold.extend(withoutPasteRules),
  Italic.extend(withoutPasteRules),
  Strike.extend(withoutPasteRules),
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

/** Writes the note, or another document in its schema, as markdown that reads back as the editor shows it. */
export function writeNoteMarkdown(editor: Editor, shown: JSONContent = editor.getJSON()): string {
  const manager = editor.markdown as MarkdownManager;
  return writeMarkdown(shown, {
    serialize: (doc) => manager.serialize(doc),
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
