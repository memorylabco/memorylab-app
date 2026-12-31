import { writeNoteMarkdown } from '@memorylab/core';
import StarterKit from '@tiptap/starter-kit';
import { Bold } from '@tiptap/extension-bold';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Italic } from '@tiptap/extension-italic';
import { OrderedList } from '@tiptap/extension-list';
import { Strike } from '@tiptap/extension-strike';
import { Markdown } from '@tiptap/markdown';
import { NoteLink, NoteLinkBracket } from './NoteLink';
import { MarkupAsText } from './MarkupAsText';
import { EscapedCharacter } from './EscapedCharacter';
import { preprocessNoteLinks } from './custom';

const longestFence = (code) => Math.max(0, ...[...code.matchAll(/^ {0,3}(`+)/gm)].map((match) => match[1].length));

// A fence longer than any fence in the code, so a fence inside it stays inside.
const FencedCodeBlock = CodeBlock.extend({
  renderMarkdown: (node, helpers) => {
    const code = node.content ? helpers.renderChildren(node.content) : '';
    const fence = '`'.repeat(Math.max(3, longestFence(code) + 1));
    return `${fence}${node.attrs?.language || ''}\n${code}\n${fence}`;
  },
});

// TipTap's list item numbers itself from 1, whatever the list's start.
const NumberedFromItsStart = OrderedList.extend({
  renderMarkdown: (node, helpers) => {
    const start = node.attrs?.start ?? 1;
    return (node.content ?? [])
      .map((item, index) => helpers.renderChildren([item]).replace(/^\d+\. /, `${start + index}. `))
      .join('\n');
  },
});

// Markdown pasted as plain text stays text, as it does when typed. Typing it still formats it.
const withoutPasteRules = { addPasteRules: () => [] };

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
  StarterKit.configure({ bold: false, italic: false, strike: false, code: false, codeBlock: false, orderedList: false }),
  Bold.extend(withoutPasteRules),
  Italic.extend(withoutPasteRules),
  Strike.extend(withoutPasteRules),
  FencedCodeBlock,
  NumberedFromItsStart,
  NoteMarkdown,
  ...MarkupAsText,
  EscapedCharacter,
  ...editing,
  noteLink,
  NoteLinkBracket,
];

/** Note markdown as the editor loads it, with `contentType: 'markdown'`. */
export const toNoteEditorContent = (markdown) => preprocessNoteLinks(markdown ?? '');
