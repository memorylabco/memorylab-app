import { tableLength, writeNoteMarkdown, type NoteNode } from '@memorylab/core';
import { getSchema, type JSONContent } from '@tiptap/core';
import { DOMParser } from '@tiptap/pm/model';
import { MarkdownManager } from '@tiptap/markdown';

import { noteExtensions } from '../editor/noteMarkdown';
import { ownMarked } from '../editor/ownMarked';

export const TABLE_LANGUAGE = 'markdown';

/** Whether a page's code block is one whole markdown table and nothing else. */
export function isTableCode(language: unknown, text: string) {
  const lines = text.split('\n');
  return language === TABLE_LANGUAGE && tableLength(lines, 0) === lines.length;
}

// A page's table is read and written as a note's is, so it means the same in either.
function noteCodec() {
  const extensions = noteExtensions();
  const schema = getSchema(extensions);
  const manager = new MarkdownManager({ marked: ownMarked(), extensions });
  // writeNoteMarkdown escapes text itself.
  (manager as unknown as { encodeTextForMarkdown: (text: string) => string }).encodeTextForMarkdown = (text) => text;
  return {
    schema,
    serialize: (doc: NoteNode) => manager.serialize(doc),
    readsFormulas: true,
    read: (markdown: string) => schema.nodeFromJSON(manager.parse(markdown)).toJSON() as NoteNode,
  };
}

let made: ReturnType<typeof noteCodec> | undefined;
const codec = () => (made ??= noteCodec());

const written = (table: JSONContent) => writeNoteMarkdown({ type: 'doc', content: [table as NoteNode] }, codec());

// Marks a page's schema lacks. Without an escape's a cell still says the same, and without a note link's it doesn't.
const NOTE_MARKS = new Set(['escapedCharacter', 'noteLink', 'noteLinkBracket']);

const inPageMarks = (node: JSONContent): JSONContent => {
  const marks = node.marks?.filter((mark) => !NOTE_MARKS.has(mark.type));
  return {
    ...node,
    ...(node.marks && { marks: marks?.length ? marks : undefined }),
    ...(node.content && { content: node.content.map(inPageMarks) }),
  };
};

function drawn(markdown: string): JSONContent | null {
  if (!isTableCode(TABLE_LANGUAGE, markdown)) return null;
  // The note's reader leaves a table it can't draw as its source.
  const [table, ...rest] = codec().read(markdown).content ?? [];
  if (table?.type !== 'table' || rest.length) return null;
  const shown = inPageMarks({ ...table, attrs: { ...table.attrs, source: markdown } } as JSONContent);
  return written(shown) === markdown ? shown : null;
}

/** The markdown of a table copied from a note, with its links to notes, which a page has none of. */
export function noteTableMarkdown(table: HTMLElement): string {
  // Its parent marks it as copied from the editor.
  const { content } = DOMParser.fromSchema(codec().schema).parseSlice(table.parentElement ?? table);
  return written(content.firstChild!.toJSON() as JSONContent);
}

const replaced = (node: JSONContent, by: (node: JSONContent) => JSONContent | null): JSONContent =>
  by(node) ?? (node.content ? { ...node, content: node.content.map((child) => replaced(child, by)) } : node);

/**
 * A stored page as its editor shows it. A page is stored in the schema v1's editor reads, which has no table, so each is
 * a code block of markdown there. One that wouldn't be saved again just as it is stays one.
 */
export const withTablesDrawn = (page: JSONContent): JSONContent =>
  replaced(page, (node) => (node.type === 'codeBlock' && node.attrs?.language === TABLE_LANGUAGE ? drawn((node.content ?? []).map(({ text }) => text ?? '').join('')) : null));

/** The page its editor shows as it is stored. */
export const withTablesAsCode = (page: JSONContent): JSONContent =>
  replaced(page, (node) =>
    node.type === 'table' ? { type: 'codeBlock', attrs: { language: TABLE_LANGUAGE }, content: [{ type: 'text', text: written(node) }] } : null,
  );
