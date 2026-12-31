import { Editor, getSchema, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { noteExtensions } from '../editor/noteMarkdown';
import { changeTable, insertTable } from '../editor/table';
import { selectedText, wholeText } from './extract/pageText';
import { pageExtensions } from './pageExtensions';
import { withTablesAsCode, withTablesDrawn } from './pageTables';

const editors: Editor[] = [];

// The tools load on their own the first time, which isn't what these tests wait for.
beforeAll(() => import('../editor/tableTools'));

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

const paragraph = (text?: string) => ({ type: 'paragraph', ...(text && { content: [{ type: 'text', text }] }) });
const code = (text: string, language: string | null = 'markdown') => ({ type: 'codeBlock', attrs: { language }, content: [{ type: 'text', text }] });
const doc = (...content: JSONContent[]) => ({ type: 'doc', content });

const table = '| War | Years |\n| --- | --- |\n| First | 264 |';

async function made(options: ConstructorParameters<typeof Editor>[0]) {
  const editor = new Editor({ element: document.createElement('div'), ...options });
  editors.push(editor);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return editor;
}

const opened = (page: JSONContent) => made({ extensions: pageExtensions, content: withTablesDrawn(page) });

/** The page as it is saved, which v1's page editor, TipTap's StarterKit and nothing else, has to open. */
function saved(editor: Editor) {
  const page = withTablesAsCode(editor.getJSON());
  expect(() => getSchema([StarterKit]).nodeFromJSON(page).check()).not.toThrow();
  return page;
}

const savedBlocks = (editor: Editor) => (saved(editor).content ?? []).map((block) => block.content?.[0]?.text ?? '');

const cells = (editor: Editor) => Array.from(editor.view.dom.querySelectorAll('th, td'), (cell) => cell.textContent);

function caretAt(editor: Editor, text: string, length = 0) {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.text?.includes(text)) at = pos + node.text.indexOf(text);
  });
  editor.commands.setTextSelection(length ? { from: at, to: at + length } : at + text.length);
}

function type(editor: Editor, text: string) {
  for (const character of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, character, insert))) view.dispatch(insert());
  }
}

describe('a table in a page', () => {
  it('is drawn, with a heading for each column', async () => {
    const editor = await opened(doc(paragraph('Rome.'), code(table)));

    expect(Array.from(editor.view.dom.querySelectorAll('th'), (cell) => cell.textContent)).toEqual(['War', 'Years']);
    expect(Array.from(editor.view.dom.querySelectorAll('td'), (cell) => cell.textContent)).toEqual(['First', '264']);
    expect(editor.view.dom.querySelector('pre')).toBeNull();
  });

  it.each([
    ['in the usual form', table],
    ['spaced and aligned its own way', '|War|Years|\n|:-|-:|\n|  First |264|'],
    ['without bars at its ends', 'War | Years\n--- | ---\nFirst | 264'],
    ['with a short row', '| War | Years |\n| --- | --- |\n| First |'],
    ['with formatting, links and escapes', '| **War** | [Years](https://a.org) |\n| --- | --- |\n| a \\| b | 2 \\* 3 |'],
    ['with inline code and a formula', '| `a*b*` | $x_1$ |\n| --- | --- |\n| c | d |'],
  ])('is saved as it was written after an edit elsewhere, %s', async (_, markdown) => {
    const editor = await opened(doc(paragraph('Rome'), code(markdown)));
    expect(editor.view.dom.querySelector('table')).not.toBeNull();
    caretAt(editor, 'Rome');
    type(editor, '!');

    expect(saved(editor).content?.slice(0, 2)).toEqual([paragraph('Rome!'), code(markdown)]);
  });

  it.each([
    ['in a list', { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('Wars'), code(table)] }] }],
    ['in a quote', { type: 'blockquote', content: [code(table)] }],
  ])('is drawn and saved %s', async (_, block) => {
    const editor = await opened(doc(block, paragraph('End')));
    expect(cells(editor)).toEqual(['War', 'Years', 'First', '264']);

    expect(saved(editor)).toEqual(doc(block, paragraph('End')));
  });

  it.each([
    ['more cells in a row than its header', code('| A | B |\n| --- | --- |\n| 1 | 2 | 3 |')],
    ['a tag in a cell', code('| A | B |\n| --- | --- |\n| one<br>two | b |')],
    ['a link to a note, which a page has none of', code('| A | B |\n| --- | --- |\n| [[n2\\|Rome]] | b |')],
    ['text beside it in its block', code(`The wars:\n\n${table}`)],
    ['space after it', code(`${table}\n`)],
    ['another language', code(table, 'text')],
    ['no language', code(table, null)],
  ])('stays a code block, unchanged, with %s', async (_, block) => {
    const editor = await opened(doc(block, paragraph('End')));

    expect(editor.view.dom.querySelector('table')).toBeNull();
    expect(saved(editor)).toEqual(doc(block, paragraph('End')));
  });
});

describe('editing a table in a page', () => {
  it('saves what is typed in a cell', async () => {
    const editor = await opened(doc(paragraph('Rome.'), code(table)));
    caretAt(editor, '264');
    type(editor, '-241 | BC');

    expect(savedBlocks(editor)[1]).toBe('| War | Years |\n| --- | --- |\n| First | 264-241 \\| BC |');
  });

  it('adds and deletes rows and columns', async () => {
    const editor = await opened(doc(code(table)));
    caretAt(editor, 'First');
    await changeTable(editor, 'addRowAfter');
    await changeTable(editor, 'addColumnBefore');
    expect(savedBlocks(editor)[0]).toBe('|  | War | Years |\n| --- | --- | --- |\n|  | First | 264 |\n|  |  |  |');

    caretAt(editor, 'First');
    await changeTable(editor, 'deleteTable');
    expect(cells(editor)).toEqual([]);
  });

  it('puts in an empty table to type in', async () => {
    const editor = await opened(doc(paragraph('Rome.')));
    caretAt(editor, 'Rome.');
    insertTable(editor);
    type(editor, 'War');

    expect(savedBlocks(editor)[1]).toBe('| War |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |');
  });

  it.each([
    ['inline code', 'use `a*b` here'],
    ['stars and signs', '2 * 3 * 4 [x] $5'],
  ])('shows %s typed in a cell the same once the page is opened again', async (_, typed) => {
    const editor = await opened(doc(code(table)));
    caretAt(editor, 'First', 'First'.length);
    type(editor, typed);
    expect(cells(editor)[2]).toBe(typed);

    const again = await opened(saved(editor));
    expect(cells(again)).toEqual(cells(editor));
  });

  it('keeps bold and a link in a cell', async () => {
    const editor = await opened(doc(code(table)));
    caretAt(editor, 'First', 'First'.length);
    editor.commands.setBold();
    caretAt(editor, '264', '264'.length);
    editor.commands.setLink({ href: 'https://a.org' });

    expect(savedBlocks(editor)[0]).toBe('| War | Years |\n| --- | --- |\n| **First** | [264](https://a.org) |');
  });
});

describe('a whole table copied', () => {
  const inPage = () => opened(doc(paragraph('startend')));
  const inNote = (markdown: string) => made({ extensions: noteExtensions(), content: markdown, contentType: 'markdown' });

  // As the editor puts its own selection on the clipboard, pasted in the middle of a sentence.
  function copied(from: Editor, first: string, last: string, into: Editor) {
    const at = [0, 0];
    from.state.doc.descendants((node, pos) => {
      if (node.text?.includes(first)) at[0] = pos + node.text.indexOf(first);
      if (node.text?.includes(last)) at[1] = pos + node.text.indexOf(last) + last.length;
    });
    const { dom } = from.view.serializeForClipboard(from.state.doc.slice(at[0]!, at[1]!, true));
    caretAt(into, 'start');
    into.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);
    return into;
  }

  // Drawn in neither, as its last row holds a cell too many.
  const undrawn = '| A | B |\n| --- | --- |\n| 1 | 2 | 3 |';

  it('from a note into a page is a table there', async () => {
    const page = copied(await inNote(`Rome.\n\n${table}`), 'War', '264', await inPage());

    expect(savedBlocks(page).slice(0, 3)).toEqual(['start', table, 'end']);
    expect(cells(page)).toEqual(['War', 'Years', 'First', '264']);
  });

  it('from a page into a note is a table there', async () => {
    const note = copied(await opened(doc(paragraph('Rome.'), code(table))), 'War', '264', await inNote('startend'));

    expect(note.getMarkdown()).toBe(`start\n\n${table}\n\nend`);
  });

  it('from a note into a sentence of a note keeps the rest of the sentence out of its last cell', async () => {
    const note = copied(await inNote(`Rome.\n\n${table}`), 'War', '264', await inNote('startend'));

    expect(note.getMarkdown()).toBe(`start\n\n${table}\n\nend`);
  });

  const aligned = '| War | Years | Won by |\n| :--- | ---: | :---: |\n| First | 264 | Rome |';

  it.each([
    ['a note into a page', () => inNote(aligned), inPage],
    ['a page into a note', () => opened(doc(code(aligned))), () => inNote('startend')],
    ['a note into a note', () => inNote(aligned), () => inNote('startend')],
  ])('from %s keeps how its columns are aligned', async (_, from, to) => {
    const into = copied(await from(), 'War', 'Rome', await to());

    expect(withTablesAsCode(into.getJSON()).content?.[1]).toEqual(code(aligned));
  });

  it('from a web page takes no alignment', async () => {
    const page = await inPage();
    page.view.pasteHTML('<table><tr><td style="text-align: left">A</td></tr><tr><td style="text-align: left">B</td></tr></table>', new Event('paste') as ClipboardEvent);

    expect(savedBlocks(page)).toContain('| A |\n| --- |\n| B |');
  });

  const linked = '| War | Won by |\n| --- | ---: |\n| First | [[n2\\|Rome]] |\n| Second | [[Rome]] |';

  it.each([
    ['its text selected', 'text'],
    ['its cells selected', 'cells'],
  ])('from a note with %s keeps its links to notes, as code', async (_, selected) => {
    const { CellSelection } = await import('@tiptap/pm/tables');
    const note = await inNote(`Rome.\n\n${linked}`);
    const found: number[] = [];
    note.state.doc.descendants((node, pos) => void (/^table(Header|Cell)$/.test(node.type.name) && found.push(pos)));
    const slice = selected === 'cells' ? CellSelection.create(note.state.doc, found[0]!, found.at(-1)!).content() : note.state.doc.slice(found[0]! + 2, found.at(-1)! + note.state.doc.nodeAt(found.at(-1)!)!.nodeSize - 2, true);
    const page = await inPage();
    caretAt(page, 'start');
    page.view.pasteHTML(note.view.serializeForClipboard(slice).dom.innerHTML, new Event('paste') as ClipboardEvent);

    expect(saved(page).content?.slice(0, 3)).toEqual([paragraph('start'), code(linked), paragraph('end')]);
  });

  it('from a note with a link to a note goes into the cells it is put over in a page’s table', async () => {
    const note = await inNote(linked);
    const { CellSelection } = await import('@tiptap/pm/tables');
    const found: number[] = [];
    note.state.doc.descendants((node, pos) => void (/^table(Header|Cell)$/.test(node.type.name) && found.push(pos)));
    const { dom } = note.view.serializeForClipboard(CellSelection.create(note.state.doc, found[0]!, found.at(-1)!).content());
    const page = await opened(doc(code(table)));
    caretAt(page, 'War');
    page.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);

    expect(cells(page)).toEqual(['War', 'Won by', 'First', '[[Rome]]', 'Second', '[[Rome]]']);
  });

  it('that can’t be drawn goes from a note into a page as it is', async () => {
    const page = copied(await inNote(undrawn), '| A', '3 |', await inPage());

    expect(saved(page).content?.slice(0, 3)).toEqual([paragraph('start'), code(undrawn), paragraph('end')]);
  });

  it('that can’t be drawn goes from a page into a note as it is', async () => {
    const note = copied(await opened(doc(code(undrawn))), '| A', '3 |', await inNote('startend'));

    expect(note.getMarkdown()).toBe(`start\n\n${undrawn}\n\nend`);
  });

  it('as a note’s own code stays code in a note', async () => {
    const fenced = `\`\`\`markdown\n${table}\n\`\`\``;
    const note = copied(await inNote(fenced), '| War', '264 |', await inNote('startend'));

    expect(note.getMarkdown()).not.toContain(`start\n\n${table}`);
  });
});

describe('the text notes are extracted from', () => {
  it('holds each table as markdown, with its cells apart', async () => {
    const editor = await opened(doc(paragraph('Rome.'), code(table), paragraph('Carthage.')));

    expect(wholeText(editor)).toBe(`Rome.\n\n${table}\n\nCarthage.`);
  });

  it('is the text selected in a cell alone, and the whole table for more than one', async () => {
    const editor = await opened(doc(paragraph('Rome.'), code(table)));
    caretAt(editor, 'First', 3);
    expect(selectedText(editor)).toBe('Fir');

    let end = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.text === 'First') end = pos + 5;
    });
    editor.commands.setTextSelection({ from: 1, to: end });
    expect(selectedText(editor)).toBe(`Rome.\n\n${table}`);
  });

  it.each([
    ['ends just before its first word', 'Start', 0, 'War', 0, 'Start'],
    ['starts just after its last word', '264', 3, 'End', 3, 'End'],
  ])('leaves out a table the selection only touches, where it %s', (_, first, after, last, upTo, expected) => {
    // The table tools move such a selection once they load.
    const editor = new Editor({ element: document.createElement('div'), extensions: pageExtensions, content: withTablesDrawn(doc(paragraph('Start'), code(table), paragraph('End'))) });
    editors.push(editor);
    const at = (text: string) => {
      let found = -1;
      editor.state.doc.descendants((node, pos) => void (node.text === text && (found = pos)));
      return found;
    };
    editor.commands.setTextSelection({ from: at(first) + after, to: at(last) + upTo });

    expect(selectedText(editor)).toBe(expected);
  });
});
