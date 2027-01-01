import { pointLinks } from '@memorylab/core';
import { Editor } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';

import { noteExtensions } from './noteMarkdown';

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

/** How the editor shows a note: its blocks, with tables that can't be drawn apart, and the id each link goes to. */
function shown(markdown: string) {
  const editor = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content: markdown, contentType: 'markdown' });
  editors.push(editor);
  const blocks: string[] = [];
  const ids: unknown[] = [];
  editor.state.doc.descendants((node) => {
    if (!node.isInline) blocks.push(node.type.name);
    for (const mark of node.marks) if (mark.type.name === 'noteLink') ids.push(mark.attrs.noteId);
  });
  return { blocks, ids };
}

it.each([
  ['in a table', '| A | B |\n| --- | --- |\n| 1 | [[X]] |\n\nSee [[X]].'],
  ['after a rule straight below a table', 'A | B\n--- | ---\n---\nSee [[X]]'],
  ['after a rule of stars straight below a table', 'A | B\n--- | ---\n***\nSee [[X]]'],
  ['in a heading straight below a table', 'A | B\n--- | ---\n1 | 2\n# See [[X]]'],
  ['in a list straight below a table', 'A | B\n--- | ---\n1 | 2\n- See [[X]]'],
  ['in a quote straight below a table', 'A | B\n--- | ---\n1 | 2\n> See [[X]]'],
  ['in a row that starts as a list from 2 would', 'A | B\n--- | ---\n2. See | [[X]]'],
  ['below an aligned column with no bars', '| A |\n:---:\n| [[X]] |'],
  ['in a table with Windows line ends', '| A |\r\n| --- |\r\n| [[X]] |'],
  ['in a table in a quote in a list', '- > | A |\n  > | --- |\n  > | [[X]] |'],
  ['in a table in a list in a quote', '> - | A |\n>   | --- |\n>   | [[X]] |'],
  ['in a table whose header is code', '`A`\n| --- |\n| [[X]] |'],
  ['below a row that is only code', 'A\n| --- |\n| `b` |\n| [[X]] |'],
  ['in a table in code', '```\n| A |\n| --- |\n| [[X]] |\n```\n\n[[X]]'],
  ['in a table in a numbered list nested by two spaces', '1. One\n  1. Two\n\n    | Q | A |\n    | --- | --- |\n    | 1 | [[X]] |'],
  ['in a table far in under a numbered item', '1. One\n\n        | Q | A |\n        | --- | --- |\n        | 1 | [[X]] |'],
  ['in a table right below the text of a numbered item', '1. One\n   | Q | A |\n   | --- | --- |\n   | 1 | [[X]] |'],
  ['in a numbered item that starts with a bar, above dashes', '1. | [[X]]\n---\n| 1 | [[X]] |'],
  ['above dashes, where its own bar would make a table', '| [[X]] |\n--- | ---'],
  ['in a list above dashes, where its own bar would make a table', '- [[X]]\n| :-: | -: |'],
  ['beside a bar in text', '[[X]] | A\n\nB | [[X]]'],
])('a link pointed at its note goes there and leaves the note’s tables as they were, %s', (_, markdown) => {
  const before = shown(markdown);

  const after = shown(pointLinks(markdown, 'X', 'x'));

  expect(after.blocks).toEqual(before.blocks);
  expect(after.ids).toEqual(before.ids.map(() => 'x'));
});
