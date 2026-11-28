import { Editor, type JSONContent } from '@tiptap/core';

import { noteExtensions, writeNoteMarkdown } from '../../editor/noteMarkdown';

const paragraphOf = (text: string): JSONContent => ({
  type: 'paragraph',
  content: text
    .split('\n')
    .flatMap((line, index): JSONContent[] => [
      ...(index > 0 ? [{ type: 'hardBreak' }] : []),
      ...(line ? [{ type: 'text', text: line }] : []),
    ]),
});

/** The AI's plain text as note markdown, written as the note editor writes text typed into it. */
export function draftMarkdown(text: string): string {
  const paragraphs = text
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const editor = new Editor({ element: null, extensions: noteExtensions() });
  try {
    return writeNoteMarkdown(editor, { type: 'doc', content: paragraphs.map(paragraphOf) });
  } finally {
    editor.destroy();
  }
}
