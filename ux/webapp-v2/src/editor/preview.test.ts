import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { plainText } from '@memorylab/core';
import { Editor } from '@tiptap/core';
import { afterEach, expect, it } from 'vitest';

import { noteExtensions } from './noteMarkdown';

const fixtures = resolve(__dirname, '../../../core/fixtures/note-markdown');
const notes = readdirSync(fixtures)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -'.md'.length), markdown: readFileSync(join(fixtures, file), 'utf8') }));

let editor: Editor;

afterEach(() => editor.destroy());

// A preview leaves out a task's box.
const withoutBoxes = (markdown: string) => markdown.replace(/^(\s*[-*+] )\[[ xX]\] /gm, '$1');

/** The text of each block the editor shows, without the brackets around a note link. */
function shownLines(markdown: string) {
  // The note's own editor shows a code span's backticks, which a preview leaves out.
  const extensions = noteExtensions({ inlineCode: true });
  editor = new Editor({ element: document.createElement('div'), extensions, content: withoutBoxes(markdown), contentType: 'markdown' });
  const lines: string[] = [];
  editor.state.doc.descendants((block) => {
    if (!block.isTextblock) return true;
    let text = '';
    block.forEach((node) => {
      if (node.marks.some((mark) => mark.type.name === 'noteLinkBracket')) return;
      if (node.type.name === 'hardBreak') text += '\n';
      else text += block.type.name === 'codeBlock' ? node.text : node.text?.replace(/\n/g, ' ');
    });
    lines.push(...text.split('\n'));
    return false;
  });
  return lines.filter((line) => line.trim());
}

it.each(notes)('a preview of $name reads as the note does in the editor', ({ markdown }) => {
  expect(plainText(markdown).split('\n').filter((line) => line.trim())).toEqual(shownLines(markdown));
});
