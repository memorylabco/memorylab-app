import { Mark, mergeAttributes, type JSONContent, type MarkdownToken } from '@tiptap/core';

// Its bar is escaped in a table, and can be elsewhere.
const RESOLVED = /^\[\[([^\]|]+?)\\?\|([^\]]+)\]\]/;
const PENDING = /^\[\[([^\]|]+)\]\]/;

/**
 * The `[[` and `]]` around a note link, kept as text so the caret moves over what is on screen. `side` keeps the
 * brackets of two links side by side apart.
 */
export const NoteLinkBracket = Mark.create({
  name: 'noteLinkBracket',
  inclusive: false,

  addAttributes: () => ({
    side: {
      default: null,
      parseHTML: (element) => element.getAttribute('data-bracket-side'),
      renderHTML: (attributes) => (attributes.side ? { 'data-bracket-side': attributes.side } : {}),
    },
  }),

  parseHTML: () => [{ tag: 'span.note-link-bracket' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { class: 'note-link-bracket' }), 0],
  renderMarkdown: (node, helpers) => helpers.renderChildren(node.content ?? []),
});

/** The text of a link between its brackets, with the noteLink mark added to what it already has. */
export function wrapWithBrackets(content: JSONContent[], noteId: string | null): JSONContent[] {
  return [
    { type: 'text', text: '[[', marks: [{ type: 'noteLinkBracket', attrs: { side: 'open' } }] },
    ...content.map((node) => ({ ...node, marks: [...(node.marks ?? []), { type: 'noteLink', attrs: { noteId } }] })),
    { type: 'text', text: ']]', marks: [{ type: 'noteLinkBracket', attrs: { side: 'close' } }] },
  ];
}

/** A link to another note: `[[noteId|text]]`, or `[[text]]` while it names a note that doesn't exist yet. */
export const NoteLink = Mark.create({
  name: 'noteLink',
  inclusive: false,

  addAttributes: () => ({
    noteId: {
      default: null,
      parseHTML: (element) => element.getAttribute('data-note-id'),
      renderHTML: (attributes) => (attributes.noteId ? { 'data-note-id': attributes.noteId } : {}),
    },
  }),

  parseHTML: () => [{ tag: 'span[data-note-id]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes, { class: HTMLAttributes['data-note-id'] ? 'note-link' : 'note-link note-link-pending' }),
    0,
  ],

  renderMarkdown: (node, helpers) => {
    const text = helpers.renderChildren(node.content ?? []);
    const noteId = node.attrs?.noteId;
    return noteId ? `${noteId}|${text}` : text;
  },

  markdownTokenizer: {
    name: 'noteLink',
    level: 'inline',
    start: (src) => src.indexOf('[['),
    tokenize: (src, _tokens, lexer) => {
      const resolved = RESOLVED.exec(src);
      const pending = resolved ? null : PENDING.exec(src);
      const match = resolved ?? pending;
      if (!match) return undefined;
      const text = resolved ? resolved[2]! : match[1]!;
      return { type: 'noteLink', raw: match[0], text, tokens: lexer.inlineTokens(text), noteId: resolved?.[1] ?? null };
    },
  },

  parseMarkdown: (token: MarkdownToken, helpers) =>
    wrapWithBrackets(helpers.parseInline(token.tokens ?? []), (token.noteId as string | null) ?? null),
});
