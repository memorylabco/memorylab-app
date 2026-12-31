import { Editor } from '@tiptap/core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { noteExtensions } from './noteMarkdown';
import { changeTable, insertTable } from './table';

const editors: Editor[] = [];

// The tools load on their own the first time, which isn't what these tests wait for.
beforeAll(() => import('./tableTools'));

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

async function opened(markdown: string) {
  const editor = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content: markdown, contentType: 'markdown' });
  editors.push(editor);
  if (editor.isActive('table') || /\|/.test(markdown)) {
    await vi.waitFor(() => expect(editor.state.plugins.length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return editor;
}

const blocks = (editor: Editor) => (editor.getJSON().content ?? []).map((block) => block.type);

function caretAt(editor: Editor, text: string, offset = text.length) {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.text?.includes(text)) at = pos + node.text.indexOf(text) + offset;
  });
  editor.commands.setTextSelection(at);
}

function press(editor: Editor, key: string, modifiers: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
  editor.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
}

function type(editor: Editor, text: string) {
  for (const character of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, character, insert))) view.dispatch(insert());
  }
}

const table = '| War | Years |\n| --- | --- |\n| First | 264 |';

describe('a markdown table in a note', () => {
  it('is drawn, with a heading for each column', async () => {
    const editor = await opened(`Rome.\n\n${table}`);

    expect(Array.from(editor.view.dom.querySelectorAll('th'), (cell) => cell.textContent)).toEqual(['War', 'Years']);
    expect(Array.from(editor.view.dom.querySelectorAll('td'), (cell) => cell.textContent)).toEqual(['First', '264']);
  });

  it.each([
    ['in the usual form', table],
    ['spaced and aligned its own way', '|War|Years|\n|:-|-:|\n|  First |264|'],
    ['without bars at its ends', 'War | Years\n--- | ---\nFirst | 264'],
    ['with a short row', '| War | Years |\n| --- | --- |\n| First |'],
    ['with formatting, links and escapes', '| **War** | [Years](https://a.org) |\n| --- | --- |\n| a \\| b | 2 \\* 3 |'],
    ['with a link to a note', '| War | Note |\n| --- | --- |\n| First | [[n2\\|Rome]] |'],
    ['with a link whose address is below it', '|A|B|\n|-|-:|\n| [here][ref] | b |\n\n[ref]: https://x.org'],
    ['with signs and an address between angle brackets', '| A<B | C>D |\n| --- | --- |\n| <https://x.org> | <a@x.org> |'],
    ['in a list', '1. Wars\n\n   | War | Years |\n   | --- | --- |\n   | First | 264 |'],
    ['in a quote', '> | War | Years |\n> | --- | --- |\n> | First | 264 |'],
  ])('is saved as it was written after an edit elsewhere, %s', async (_, markdown) => {
    const editor = await opened(`Rome\n\n${markdown}`);
    expect(editor.view.dom.querySelector('table')).not.toBeNull();
    caretAt(editor, 'Rome');
    type(editor, '!');

    expect(editor.getMarkdown()).toBe(`Rome!\n\n${markdown}`);
  });

  it.each([
    ['a row with more cells than its header', '| War | Years |\n| --- | --- |\n| First | 264 | lost |'],
    ['a cell after an escaped backslash and a bar', '| War | Years |\n| --- | --- |\n| First\\\\|264|lost |'],
    ['a line break in a cell', '| War | Years |\n| --- | --- |\n| First | 264<br>241 |'],
    ['a list in a cell', '| War | Years |\n| --- | --- |\n| First | <ul><li>264</li></ul> |'],
  ])('stays as its text, unchanged, with %s', async (_, markdown) => {
    const editor = await opened(`Rome\n\n${markdown}`);
    caretAt(editor, 'Rome');
    type(editor, '!');

    expect(blocks(editor).slice(0, 2)).toEqual(['paragraph', 'markdownSource']);
    expect(editor.getMarkdown()).toBe(`Rome!\n\n${markdown}`);
  });
});

describe('a cell', () => {
  it('is saved with what is typed in it, and the columns keep how they are aligned', async () => {
    const editor = await opened('|War|Years|\n|:-:|-:|\n|First|264|');
    caretAt(editor, '264');
    type(editor, '-241 BC');

    expect(editor.getMarkdown()).toBe('| War | Years |\n| :---: | ---: |\n| First | 264-241 BC |');
  });

  it.each(['a | b', '5 * 3 = 15 and 2 * 4 = 8', '# one', '- one', '1. one', '[x](y)', 'C:\\dir\\', 'a \\| b', '`a | b`', '<br>', '_id and _rev', '---', '$5 | $10', '[[Rome'])(
    'reads back as it was typed: %s',
    async (typed) => {
      const editor = await opened(table);
      caretAt(editor, 'First');
      type(editor, ` ${typed}`);
      const markdown = editor.getMarkdown();
      const reopened = await opened(markdown);

      expect({ markdown, blocks: blocks(reopened)[0] }).toEqual({ markdown, blocks: 'table' });
      expect(reopened.view.dom.querySelectorAll('td')[0]!.textContent).toBe(`First ${typed}`);
      expect(reopened.getMarkdown()).toBe(markdown);
    },
  );

  it('saves the note as it was once an edit is undone', async () => {
    const markdown = '|War|Years|\n|-|-|\n|First|264|';
    const editor = await opened(markdown);
    caretAt(editor, '264');
    type(editor, '!');
    press(editor, 'z', { ctrlKey: true });

    expect(editor.getMarkdown()).toBe(markdown);
  });

  it.each([
    ['text', (editor: Editor) => editor.view.pasteText(' Punic\nWar', new Event('paste') as ClipboardEvent), 'First Punic War'],
    ['a page', (editor: Editor) => editor.view.pasteHTML('<p>Punic</p><p><b>War</b></p>', new Event('paste') as ClipboardEvent), 'FirstPunic **War**'],
  ])('takes several lines pasted from %s as one', async (_, paste, cell) => {
    const editor = await opened(table);
    caretAt(editor, 'First');
    paste(editor);

    expect(editor.getMarkdown()).toBe(`| War | Years |\n| --- | --- |\n| ${cell} | 264 |`);
  });

  it('takes cells pasted over it and those beside it', async () => {
    const editor = await opened(table);
    caretAt(editor, 'First');
    editor.view.pasteHTML('<table><tr><td>Second</td><td>218</td></tr></table>', new Event('paste') as ClipboardEvent);

    expect(editor.getMarkdown()).toBe('| War | Years |\n| --- | --- |\n| Second | 218 |');
  });
});

describe('text copied from a cell', () => {
  it('takes nothing of the rest of its table to the clipboard', async () => {
    const editor = await opened('| War | Years |\n| --- | --- |\n| First | secret |');
    caretAt(editor, 'First', 0);
    const { from } = editor.state.selection;
    const { dom } = editor.view.serializeForClipboard(editor.state.doc.slice(from, from + 'First'.length, true));

    expect(dom.innerHTML).toContain('First');
    expect(dom.innerHTML).not.toContain('secret');
  });
});

describe('the keyboard in a table', () => {
  it('goes to the next cell on Tab and back on Shift+Tab, and adds a row after the last', async () => {
    const editor = await opened(table);
    caretAt(editor, 'First');

    expect(press(editor, 'Tab')).toBe(true);
    type(editor, '241');
    press(editor, 'Tab');
    type(editor, 'Second');
    press(editor, 'Tab', { shiftKey: true });
    press(editor, 'Tab', { shiftKey: true });
    type(editor, 'I');

    expect(editor.getMarkdown()).toBe('| War | Years |\n| --- | --- |\n| I | 241 |\n| Second |  |');
  });

  it.each([
    ['one', 'two', false, '| A | B |\n| --- | --- |\n| one | two |\n| added |  |'],
    ['two', 'one', false, '| A | B |\n| --- | --- |\n| one | two |\n| added |  |'],
    ['one', 'two', true, '| A | B |\n| --- | --- |\n| added | two |'],
    ['two', 'one', true, '| A | B |\n| --- | --- |\n| added | two |'],
  ])('goes on from the later of the cells selected from %s to %s, with Shift held: %s', async (from, to, shiftKey, saved) => {
    const editor = await opened('| A | B |\n| --- | --- |\n| one | two |');
    const { CellSelection } = await import('@tiptap/pm/tables');
    const cells: Record<string, number> = {};
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell') cells[node.textContent] = pos;
    });
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[from]!, cells[to]!)));
    press(editor, 'Tab', { shiftKey });
    type(editor, 'added');

    expect(editor.getMarkdown()).toBe(saved);
  });

  it('leaves Tab to the browser outside a table', async () => {
    const editor = await opened(`Rome.\n\n${table}`);
    caretAt(editor, 'Rome.');

    expect(press(editor, 'Tab')).toBe(false);
  });

  it('goes down a row on Enter, and out from the last', async () => {
    const editor = await opened(table);
    caretAt(editor, 'War');
    press(editor, 'Enter');
    type(editor, '!');
    press(editor, 'Enter');
    type(editor, 'After');

    expect(editor.getMarkdown()).toBe('| War | Years |\n| --- | --- |\n| First! | 264 |\n\nAfter');
  });
});

describe('the table menu', () => {
  it.each([
    ['addRowBefore', '| War | Years |\n| --- | ---: |\n|  |  |\n| First | 264 |'],
    ['addRowAfter', '| War | Years |\n| --- | ---: |\n| First | 264 |\n|  |  |'],
    ['addColumnBefore', '| War |  | Years |\n| --- | --- | ---: |\n| First |  | 264 |'],
    ['addColumnAfter', '| War | Years |  |\n| --- | ---: | --- |\n| First | 264 |  |'],
    ['deleteRow', '| War | Years |\n| --- | ---: |'],
    ['deleteColumn', '| War |\n| --- |\n| First |'],
    ['deleteTable', ''],
  ] as const)('%s changes the table around the caret', async (command, saved) => {
    const editor = await opened('| War | Years |\n| --- | ---: |\n| First | 264 |');
    caretAt(editor, '264');
    await changeTable(editor, command);

    expect(editor.getMarkdown()).toBe(saved);
    expect(() => editor.state.doc.check()).not.toThrow();
  });

  it('keeps how the columns are aligned under a header added above the old one', async () => {
    const editor = await opened('| A | B |\n| :---: | ---: |\n| 1 | 2 |');
    caretAt(editor, 'A');
    await changeTable(editor, 'addRowBefore');

    expect(editor.getMarkdown()).toBe('|  |  |\n| :---: | ---: |\n| A | B |\n| 1 | 2 |');
  });

  it('makes the next row the header when the header is deleted, and the table goes with its last row', async () => {
    const editor = await opened(table);
    caretAt(editor, 'War');
    await changeTable(editor, 'deleteRow');
    expect(editor.getMarkdown()).toBe('| First | 264 |\n| --- | --- |');
    expect(editor.view.dom.querySelectorAll('th')).toHaveLength(2);

    await changeTable(editor, 'deleteRow');
    expect(editor.getMarkdown()).toBe('');
  });
});

describe('a table pasted into a note', () => {
  it('is drawn, with its formatting and links, one line to a cell, and a cell wherever one reached across', async () => {
    const editor = await opened('');
    editor.view.pasteHTML(
      '<table><caption>Wars</caption><tr><th colspan="2">War</th></tr><tr><td><p><b>First</b></p><p>Punic</p></td><td><a href="https://a.org">264</a><br>241</td></tr></table>',
      new Event('paste') as ClipboardEvent,
    );

    expect(editor.getMarkdown()).toBe('Wars\n\n| War |  |\n| --- | --- |\n| **First** Punic | [264](https://a.org) 241 |');
    expect(editor.view.dom.querySelectorAll('td')).toHaveLength(2);
  });

  const html = '<table><tr><th>War</th><th>Years</th></tr><tr><td>First</td><td>264</td></tr></table>';

  it.each([
    ['at the end of a note', '', '', html, `${table}\n\nAfter`],
    ['at the end of a note with text', 'Rome fought.', 'Rome fought.', html, `Rome fought.\n\n${table}\n\nAfter`],
    ['above other text', 'Rome fought.\n\nCarthage lost.', 'Rome fought.', html, `Rome fought.\n\n${table}\n\nAfterCarthage lost.`],
    ['with text copied after it', '', '', `${html}<p>Carthage lost.</p>`, `${table}\n\nCarthage lost.After`],
    ['with text copied before it', '', '', `<p>Rome fought.</p>${html}`, `Rome fought.\n\n${table}\n\nAfter`],
  ])('%s leaves the caret below it', async (_, markdown, caret, pasted, saved) => {
    const editor = await opened(markdown);
    if (caret) caretAt(editor, caret);
    editor.view.pasteHTML(pasted, new Event('paste') as ClipboardEvent);
    type(editor, 'After');

    expect(editor.getMarkdown()).toBe(saved);
  });

  it('is taken back whole by one Undo', async () => {
    const editor = await opened('Rome fought.');
    caretAt(editor, 'Rome fought.');
    editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
    press(editor, 'z', { ctrlKey: true });

    expect(editor.getJSON().content).toEqual((await opened('Rome fought.')).getJSON().content);
  });

  it.each([
    ['text', (editor: Editor) => editor.view.pasteText(' Punic', new Event('paste') as ClipboardEvent)],
    ['a page’s text', (editor: Editor) => editor.view.pasteHTML('<p> Punic</p>', new Event('paste') as ClipboardEvent)],
  ])('leaves the caret in the cell %s was pasted into', async (_, paste) => {
    const editor = await opened(table);
    caretAt(editor, 'First');
    paste(editor);
    type(editor, '!');

    expect(editor.getMarkdown()).toMatch(/\| First ?Punic! \| 264 \|$/);
  });
});

describe('a new table', () => {
  const empty = '|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |';

  it.each([
    ['in place of an empty note', '', 0, empty],
    ['below the paragraph the caret is in', 'Rome.\n\nCarthage.', 3, `Rome.\n\n${empty}\n\nCarthage.`],
    ['in the list item the caret is in', '- Rome\n- Carthage', 5, `- Rome\n\n${empty.replace(/^/gm, '  ')}\n- Carthage`],
    ['below a code block', '```\nRome\n```', 2, `\`\`\`\nRome\n\`\`\`\n\n${empty}`],
  ])('goes in %s, with the caret in its first cell', async (_, markdown, caret, saved) => {
    const editor = await opened(markdown);
    if (caret) editor.commands.setTextSelection(caret);
    insertTable(editor);

    expect(editor.getMarkdown()).toBe(saved);
    type(editor, 'War');
    const reopened = await opened(editor.getMarkdown());
    expect(reopened.view.dom.querySelector('th')!.textContent).toBe('War');
    expect(reopened.view.dom.querySelectorAll('td')).toHaveLength(6);
    expect(() => editor.state.doc.check()).not.toThrow();
  });

  it('is taken back by one Undo', async () => {
    const editor = await opened('Rome.');
    insertTable(editor);
    expect(editor.getMarkdown()).toContain(empty);
    press(editor, 'z', { ctrlKey: true });

    expect(editor.getMarkdown()).toBe('Rome.');
  });
});
