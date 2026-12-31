import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { formulasInContent, plainText, tableCells, tableLength, type NoteNode } from '@memorylab/core';
import { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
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

const isTable = (block: ProseMirrorNode) => block.type.name === 'markdownSource' && tableLength(block.textContent.split('\n'), 0) > 0;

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
      else text += block.type.name === 'codeBlock' || isTable(block) ? node.text : node.text?.replace(/\n/g, ' ');
    });
    lines.push(...(isTable(block) ? [text] : text.split('\n')));
    return false;
  });
  // This editor leaves a table as its markdown.
  return lines.flatMap((line) => (tableLength(line.split('\n'), 0) > 0 ? tableCells(line).map((cells) => cells.join(' ')) : [line])).filter((line) => line.trim());
}

/** What the note's own editor shows of each block and row of a table, with a formula as its TeX. */
function drawnLines(markdown: string) {
  editor = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content: markdown, contentType: 'markdown' });
  const textOf = (block: NoteNode) => {
    const text = (block.content ?? []).map((node) => (node.type === 'hardBreak' ? '\n' : (node.text ?? ''))).join('');
    if (block.type === 'codeBlock') return text;
    return formulasInContent(block.content).reduceRight((shown, { from, to, tex }) => shown.slice(0, from) + tex + shown.slice(to), text).replace(/\s+/g, ' ');
  };
  const lines: string[] = [];
  const read = (node: NoteNode) => {
    if (node.type === 'tableRow') lines.push((node.content ?? []).map((cell) => textOf(cell.content![0]!)).filter(Boolean).join(' '));
    else if (node.content?.some(({ type }) => type === 'text')) lines.push(...textOf(node).split('\n'));
    else node.content?.forEach(read);
  };
  read(editor.getJSON() as NoteNode);
  return lines.filter((line) => line.trim());
}

it.each(notes)('a preview of $name reads as the note does in the editor', ({ markdown }) => {
  expect(plainText(markdown).split('\n').filter((line) => line.trim())).toEqual(shownLines(markdown));
});

const table = '| A | B |\n| --- | --- |\n| x | $y^2$ |';

it.each([
  ['a table', table],
  ['a table right under text', `Text\n${table}`],
  ['a table indented as code', table.replace(/^/gm, '    ')],
  ['a table with a list right below', `${table}\n- Read | write`],
  ['a table with a numbered list right below', `${table}\n1. Read | write`],
  ['a table with a heading right below', `${table}\n# Read | write`],
  ['a table with a quote right below', `${table}\n> Read | write`],
  ['a table with code right below', `${table}\n\`\`\`\na | b\n\`\`\``],
  ['a table with indented code right below', `${table}\n    a | b`],
  ...['***', '---', '___', '- - -', '-----'].map((rule) => [`a table with the rule ${rule} right below`, `${table}\n${rule}\nRead | write`]),
  ['a table of one column with a rule right below', '| A |\n| --- |\n| x |\n---\nRead | write'],
  ['a table with text right below, which is a row', `${table}\nafter\nthat`],
  ['a table of one column', '| A |\n| --- |\n| x |\n| y |'],
  ['a table of one column with code right below', '| A |\n| --- |\n| x |\n```\na | b\n```'],
  ['a table in a list item', '- a\n\n  | A | B |\n  | --- | --- |\n  | x | y |\n- b | c'],
  ['a table that starts a list item', '- | A | B |\n  | --- | --- |\n  | x | y |\n- b'],
  ['a table in a quote', table.replace(/^/gm, '> ')],
  ['a heading over dashes with a bar', '# a | b\n--- | ---'],
  ['a formula with a line that starts as a list does', '$$\nx\n+ y\n- z\n$$'],
  ['a formula with lines of every other kind', '$$\nx\n= y\n=\n> z\n1. 2\n$$'],
  ['such a formula after a sentence and before another', 'So\n$$\nx\n+ y\n$$\nholds.'],
  ['such a formula that starts in a sentence', 'So $$x\n+ y$$ holds.\nYes.'],
  ['such a formula in brackets', '\\[\nf = \\begin{cases} 1 \\\\\n- 1 \\end{cases}\n\\]'],
  ['such a formula in an item', '- a\n\n  $$\n  x\n  + y\n  $$\n- b'],
  ['such a formula in a quote', '> $$\n> x\n> + y\n> $$'],
  ['such a formula above a table', `$$\nx\n+ y\n$$\n\n${table}`],
  ['prices in a list', '- $5 | 6\n- $7 to $9\n- US$8'],
  ['two dollar signs never closed', 'Paid $$ in\n- cash\n- cheques'],
])('a preview reads %s as the note does', (_, markdown) => {
  expect(plainText(markdown).split('\n').filter((line) => line.trim())).toEqual(drawnLines(markdown));
});
