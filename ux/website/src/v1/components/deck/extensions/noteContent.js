import StarterKit from '@tiptap/starter-kit';
import { CodeBlock } from '@tiptap/extension-code-block';
import { OrderedList } from '@tiptap/extension-list';
import { NoteLink, NoteLinkBracket } from './NoteLink';
import { MarkupAsText } from './MarkupAsText';
import { EscapedCharacter, MarkdownWithEscapes } from './EscapedCharacter';
import { preprocessNoteLinks } from '../../../utils/content-formatter/custom';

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

/**
 * The extensions that decide how a note's markdown is read and written. The
 * web's InlineEditor and the phone's editor bundle both build from this list,
 * so a note saved on one reads the same on the other.
 *
 * @param {object}   [options]
 * @param {object}   [options.noteLink] - NoteLink, configured by the caller
 * @param {object[]} [options.editing]  - Extensions with no schema, such as a placeholder
 */
export const noteContentExtensions = ({ noteLink = NoteLink, editing = [] } = {}) => [
  StarterKit.configure({ code: false, codeBlock: false, orderedList: false }),
  FencedCodeBlock,
  NumberedFromItsStart,
  MarkdownWithEscapes,
  ...MarkupAsText,
  EscapedCharacter,
  ...editing,
  noteLink,
  NoteLinkBracket,
];

/** Note markdown as the editor loads it, with `contentType: 'markdown'`. */
export const toNoteEditorContent = (markdown) => preprocessNoteLinks(markdown ?? '');
